import {
  createSdkMcpServer,
  query,
  tool,
  type Options,
  type Query,
  type SDKMessage,
  type SDKRateLimitInfo,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { ChatModel, PlanLimit, PlanUsage } from "shared";
import { claudeSetup } from "./config.js";
import { findLogin } from "./login.js";
import {
  ChatFailure,
  type ChatProvider,
  type ChatTool,
  type PastTurn,
  type Picture,
  type Question,
  type ReplyRequest,
} from "./provider.js";

const MODELS: Record<ChatModel, string> = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-6",
  opus: "claude-opus-5-6",
};

/** Close the process of a conversation that's paused for this long */
const IDLE_MS = 10 * 60_000;
/** Give up when nothing arrives for this long */
const SILENCE_MS = 60_000;
/** Then start again with only the latest messages, or it keeps growing */
const MAX_TURNS = 30;
/** Each needs about 150 MB of memory */
const MAX_QUESTIONS = 2;

type Content = Exclude<SDKUserMessage["message"]["content"], string>;

interface Conversation {
  chatId: string;
  key: string;
  token: string | undefined;
  lastTurnId: string | null;
  turns: number;
  /** The start of the conversation, until the first message is sent */
  preface: Content;
  send: (content: Content) => void;
  query: Query;
}

/** What all users share, to limit how much memory Claude Code needs */
const questions = new Set<Query>();
const waiting: (() => void)[] = [];
let latest: ClaudeProvider | null = null;

/**
 * Claude, through Claude Code and the Claude plan of a user. The process of the
 * latest conversation stays open, because starting one takes a few seconds.
 */
export class ClaudeProvider implements ChatProvider {
  #conversation: Conversation | null = null;
  #idle: Timer | undefined;
  #usage: PlanUsage | null = null;
  /** Until then, answers would be paid for with extra usage */
  #paidUntil: Date | null = null;
  #questions = new Set<Query>();
  #token: string | undefined;

  /** With `tested`, it uses that token instead of the saved one */
  constructor(
    private readonly userId: string,
    private readonly tested?: string,
  ) {}

  usage() {
    this.#findToken();
    return this.#usage;
  }

  async test(token: string) {
    // Another one, so that it doesn't mix up what is known about the saved token
    await new ClaudeProvider(this.userId, token).ask({
      model: "haiku",
      instructions: "This checks whether you can be reached.",
      text: "Answer with true.",
      answer: z.object({ reached: z.boolean() }),
    });
  }

  /** The token to use now. A new one can be of another plan, with its own limits. */
  #findToken(): { found: boolean; token: string | undefined } {
    const login = this.tested ? { token: this.tested } : findLogin(this.userId);
    if (login?.token !== this.#token) {
      this.#token = login?.token;
      this.#usage = null;
      this.#paidUntil = null;
    }
    return { found: !!login, token: login?.token };
  }

  /** Throws when it can't be used */
  #login(): string | undefined {
    const { found, token } = this.#findToken();
    if (!found)
      throw new ChatFailure("CLAUDE_LOGIN", "Save your Claude token in Settings, under Chat.");
    if (this.#paidUntil && this.#paidUntil > new Date()) throw planLimit(this.#paidUntil);
    return token;
  }

  close(chatId?: string) {
    if (chatId === undefined) for (const question of this.#questions) question.close();
    if (chatId === undefined || this.#conversation?.chatId === chatId) this.#hangUp();
  }

  #hangUp() {
    clearTimeout(this.#idle);
    this.#conversation?.query.close();
    this.#conversation = null;
  }

  async reply(request: ReplyRequest, onText: (text: string) => void, signal: AbortSignal) {
    signal.throwIfAborted();
    const token = this.#login();
    clearTimeout(this.#idle);
    const open = this.#conversation;
    const continues =
      open?.chatId === request.chatId &&
      open.key === request.key &&
      open.token === token &&
      open.lastTurnId === request.previousTurnId &&
      open.turns < MAX_TURNS;

    let started = false;
    const run = async () => {
      const conversation =
        continues && this.#conversation ? this.#conversation : this.#start(request, token);
      conversation.send([
        ...conversation.preface.splice(0),
        ...pictureContent(request.picture),
        { type: "text", text: request.text },
      ]);
      const { text } = await this.#read(conversation.query, signal, (part) => {
        started = true;
        onText(part);
      });
      if (!text.trim()) throw new ChatFailure("CLAUDE_FAILED", "Claude gave no answer. Try again.");
      conversation.lastTurnId = request.turnId;
      conversation.turns++;
      return text;
    };

    try {
      return await run().catch((err) => {
        // The process may have ended while nobody was talking to it
        if (!continues || started || signal.aborted || err instanceof ChatFailure) throw err;
        this.#hangUp();
        return run();
      });
    } catch (err) {
      // What it still sends is for a message that's over, so don't listen to it
      this.#hangUp();
      throw err;
    } finally {
      this.#idle = setTimeout(() => this.#hangUp(), IDLE_MS);
      this.#idle.unref();
    }
  }

  async ask<T>({ model, instructions, text, answer }: Question<T>): Promise<T> {
    while (questions.size >= MAX_QUESTIONS)
      await new Promise<void>((resolve) => waiting.push(resolve));
    const token = this.#login();

    // `$schema` isn't among what Claude Code accepts
    const { $schema: _, ...schema } = z.toJSONSchema(answer);
    const question = query({
      prompt: text,
      options: {
        ...this.#options(model, instructions, token),
        outputFormat: { type: "json_schema", schema },
      },
    });
    questions.add(question);
    this.#questions.add(question);
    try {
      const { answer: given } = await this.#read(question, AbortSignal.timeout(SILENCE_MS));
      const parsed = answer.safeParse(given);
      if (!parsed.success)
        throw new ChatFailure("CLAUDE_FAILED", "Claude gave no useful answer. Try again.");
      return parsed.data;
    } finally {
      question.close();
      questions.delete(question);
      this.#questions.delete(question);
      waiting.shift()?.();
    }
  }

  #options(model: ChatModel, instructions: string, token: string | undefined): Options {
    const { executable, cwd, env } = claudeSetup(this.userId, token);
    return {
      model: MODELS[model],
      systemPrompt: instructions,
      // Chatting should be quick more than clever
      effort: "low",
      pathToClaudeCodeExecutable: executable,
      cwd,
      env,
      // Nothing from the computer that it runs on: no files, commands, settings
      // or saved conversations
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
    };
  }

  #start(
    { chatId, key, model, context }: ReplyRequest,
    token: string | undefined,
  ): Conversation {
    // Answers wait for each other, so another user's conversation is only paused
    if (latest) latest.#hangUp();
    this.#hangUp();
    latest = this;
    const { instructions, tools, history } = context();

    const messages: SDKUserMessage[] = [];
    let wake = () => {};
    // It stays open until the query is closed
    async function* input() {
      while (true) {
        const next = messages.shift();
        if (next) yield next;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    }

    return (this.#conversation = {
      chatId,
      key,
      token,
      lastTurnId: null,
      turns: 0,
      preface: historyContent(history),
      send(content) {
        messages.push({
          type: "user",
          parent_tool_use_id: null,
          message: { role: "user", content },
        });
        wake();
      },
      query: query({
        prompt: input(),
        options: {
          ...this.#options(model, instructions, token),
          ...toolOptions(tools),
          includePartialMessages: true,
        },
      }),
    });
  }

  /** Read everything up to the end of an answer */
  async #read(
    messages: Query,
    signal: AbortSignal,
    onText?: (text: string) => void,
  ): Promise<{ text: string; answer: unknown }> {
    let text = "";
    let problem: string | undefined;
    let limitedUntil: Date | null = null;
    const add = (part: string) => {
      text += part;
      onText?.(part);
    };

    while (true) {
      const { value: message, done } = await soon(messages.next(), signal);
      if (done) throw new Error("Claude Code stopped");

      if (message.type === "stream_event" && !message.parent_tool_use_id) {
        const { event } = message;
        // It can write some more after looking something up
        if (event.type === "content_block_start" && event.content_block.type === "text" && text)
          add("\n\n");
        if (event.type === "content_block_delta" && event.delta.type === "text_delta")
          add(event.delta.text);
      } else if (message.type === "assistant") {
        problem ??= message.error;
      } else if (message.type === "rate_limit_event") {
        const info = message.rate_limit_info;
        this.#noteUsage(info);
        if (info.status === "rejected") limitedUntil = toDate(info.resetsAt);
        if (info.isUsingOverage) {
          // An hour, if Claude doesn't say when the plan can be used again
          this.#paidUntil = toDate(info.resetsAt) ?? new Date(Date.now() + 60 * 60_000);
          throw planLimit(this.#paidUntil);
        }
      } else if (message.type === "result") {
        if (problem || message.is_error || message.subtype !== "success")
          throw toFailure(problem, limitedUntil, message);
        return { text: text || message.result, answer: message.structured_output };
      }
    }
  }

  #noteUsage(info: SDKRateLimitInfo) {
    // Not among the SDK's types. Without it, only one of the two is known.
    const { unifiedWindows: windows } = info as {
      unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number } | undefined>;
    };
    const limit = (type: "five_hour" | "seven_day", known?: PlanLimit | null): PlanLimit | null => {
      const window = windows?.[type] ?? (info.rateLimitType === type ? info : undefined);
      if (window?.utilization === undefined) return known ?? null;
      return {
        used: window.utilization,
        resetsAt: toDate(window.resetsAt)?.toISOString() ?? null,
      };
    };
    this.#usage = {
      fiveHour: limit("five_hour", this.#usage?.fiveHour),
      sevenDay: limit("seven_day", this.#usage?.sevenDay),
    };
  }
}

const toDate = (seconds: number | undefined) =>
  seconds === undefined ? null : new Date(seconds * 1000);

const planLimit = (resetsAt: Date | null) =>
  new ChatFailure("PLAN_LIMIT", "Your Claude plan's limit is used up.", resetsAt);

const LOGIN_PROBLEMS = [
  "authentication_failed",
  "oauth_org_not_allowed",
  "account_on_hold",
  "verification_required",
  "billing_error",
];

function toFailure(
  problem: string | undefined,
  limitedUntil: Date | null,
  message: Extract<SDKMessage, { type: "result" }>,
): ChatFailure {
  const details = message.subtype === "success" ? message.result : message.errors.join("\n");
  console.error("[CHAT]", problem ?? message.subtype, details);
  if (limitedUntil || problem === "rate_limit") return planLimit(limitedUntil);
  if (problem && LOGIN_PROBLEMS.includes(problem))
    return new ChatFailure(
      "CLAUDE_LOGIN",
      "Claude doesn't accept the token. It may have expired: tokens last a year.",
    );
  if (problem === "overloaded" || problem === "server_error")
    return new ChatFailure("CLAUDE_FAILED", "Claude is busy at the moment. Try again soon.");
  return new ChatFailure("CLAUDE_FAILED", "Claude couldn't answer. Try again.");
}

/** Wait for `promise`, unless `signal` stops it or it takes too long */
async function soon<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  let stop = () => {};
  let timer: Timer | undefined;
  const never = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
    timer = setTimeout(
      () => reject(new ChatFailure("CLAUDE_FAILED", "Claude took too long. Try again.")),
      SILENCE_MS,
    );
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([promise, never]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

function toolOptions(tools: ChatTool[]): Options {
  if (tools.length === 0) return {};
  const name = "flute";
  return {
    mcpServers: {
      [name]: createSdkMcpServer({
        name,
        tools: tools.map(({ name, description, input, run }) =>
          tool(name, description, input, async (given) => ({
            content: [{ type: "text", text: run(given) }],
          })),
        ),
      }),
    },
    allowedTools: tools.map((t) => `mcp__${name}__${t.name}`),
  };
}

function pictureContent(picture: Picture | undefined): Content {
  if (!picture) return [];
  return [
    {
      type: "image",
      source: {
        type: "base64",
        media_type: picture.type,
        data: picture.data.toString("base64"),
      },
    },
  ];
}

/** What was said before, for a new process. It can only be given as a message. */
function historyContent(history: PastTurn[]): Content {
  if (history.length === 0) return [];
  return [
    { type: "text", text: "<conversation-so-far>" },
    ...history.flatMap(({ text, reply, picture }): Content => [
      ...pictureContent(picture),
      {
        type: "text",
        text: [text && `Learner: ${text}`, reply && `You: ${reply}`].filter(Boolean).join("\n"),
      },
    ]).filter((block) => block.type !== "text" || block.text),
    { type: "text", text: "</conversation-so-far>\nThe learner's next message:" },
  ];
}
