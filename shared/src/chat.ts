/** Practising a language by chatting with Claude */

/** `auto` follows how the user writes. The others are those of the CEFR. */
export const LEVELS = ["auto", "a1", "a2", "b1", "b2", "c1", "c2"] as const;
export const CORRECTION_MODES = ["off", "ask", "always"] as const;
export const CHAT_MODELS = ["haiku", "sonnet", "opus"] as const;
export const CHAT_KINDS = ["chat", "roleplay", "lesson", "words"] as const;

export type Level = (typeof LEVELS)[number];
export type CorrectionMode = (typeof CORRECTION_MODES)[number];
export type ChatModel = (typeof CHAT_MODELS)[number];
export type ChatKind = (typeof CHAT_KINDS)[number];

export interface ChatSettings {
  /** Tell Claude which words the user is learning, to use them */
  practise: boolean;
  corrections: CorrectionMode;
  level: Level;
  /**
   * How many of Claude's words may be new to the user, in percent. Null is what
   * suits the level, and 100 is any number.
   */
  newWords: number | null;
  model: ChatModel;
}

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  practise: false,
  corrections: "always",
  level: "auto",
  newWords: null,
  model: "sonnet",
};

/**
 * About 90% of the words should be familiar. Unlike in a book, the others are
 * one click away from a translation. Higher levels need rarer words.
 */
export const suggestedNewWords = (level: Level): number =>
  level === "b2" || level === "c1" || level === "c2" ? 15 : 10;

/** The valid settings in `value`, and the others from `base` */
export function readChatSettings(
  value: unknown,
  base: ChatSettings = DEFAULT_CHAT_SETTINGS,
): ChatSettings {
  const given = (value ?? {}) as Record<string, unknown>;
  const oneOf = <T extends string>(options: readonly T[], key: string, other: T) =>
    options.includes(given[key] as T) ? (given[key] as T) : other;
  return {
    practise: typeof given.practise === "boolean" ? given.practise : base.practise,
    corrections: oneOf(CORRECTION_MODES, "corrections", base.corrections),
    level: oneOf(LEVELS, "level", base.level),
    newWords:
      given.newWords === null ||
      (Number.isInteger(given.newWords) &&
        (given.newWords as number) >= 1 &&
        (given.newWords as number) <= 100)
        ? (given.newWords as number | null)
        : base.newWords,
    model: oneOf(CHAT_MODELS, "model", base.model),
  };
}

export interface PractiseWord {
  term: string;
  translation: string | null;
}

export interface CorrectionNote {
  before: string;
  after: string;
  /** In the user's own language */
  why: string;
  /** "better" is correct already, but sounds less natural */
  kind: "mistake" | "better";
}

/** Without notes, there was nothing to correct */
export interface Correction {
  corrected: string;
  notes: CorrectionNote[];
}

/**
 * - `running`: Claude is answering
 * - `done`: answered
 * - `stopped`: the user stopped the answer, which may be incomplete
 * - `failed`: not answered, see `error`
 */
export type TurnState = "running" | "done" | "stopped" | "failed";

export type ChatErrorCode =
  /** The Claude plan's limit is used up */
  | "PLAN_LIMIT"
  /** Flute isn't logged in to Claude, or not anymore */
  | "CLAUDE_LOGIN"
  /** Flute was restarted while Claude was answering */
  | "INTERRUPTED"
  | "CLAUDE_FAILED"
  /** Only in the browser: Flute can't be reached */
  | "OFFLINE";

export interface ChatError {
  code: ChatErrorCode;
  message: string;
  /** When a limit ends */
  resetsAt?: string | null;
}

export interface ChatTurn {
  id: string;
  /** Empty when Claude starts the conversation */
  text: string;
  imageUrl: string | null;
  reply: string;
  /** Null when the message wasn't checked */
  correction: Correction | null;
  /** The reply in easier words, if it was asked for */
  simpler: string | null;
  state: TurnState;
  error: ChatError | null;
  createdAt: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  kind: ChatKind;
  language: { id: number; code: string; name: string };
  /** The start of the last message */
  preview: string;
  finished: boolean;
  updatedAt: string;
}

export interface Chat extends ChatSummary {
  nativeLanguage: { id: number; code: string; name: string };
  scenario: string | null;
  lesson: { id: string; title: string } | null;
  settings: ChatSettings;
  /** Only when practising them is on */
  words: PractiseWord[];
  turns: ChatTurn[];
}

export interface ChatRecap {
  /** Words from this chat that were saved since it started */
  saved: PractiseWord[];
  corrections: CorrectionNote[];
  /** Words to practise that came up in the chat */
  practised: PractiseWord[];
  messages: number;
}

export interface PlanLimit {
  /** From 0 to 1 */
  used: number;
  resetsAt: string | null;
}

/** How much of the Claude plan is used. Null until Claude has told Flute. */
export interface PlanUsage {
  fiveHour: PlanLimit | null;
  sevenDay: PlanLimit | null;
}

/** How a user logs in to Claude */
export interface ClaudeLogin {
  /**
   * - `settings`: with the token that the user saved
   * - `computer`: as whoever uses Claude Code there, while developing
   */
  from: "settings" | "computer";
  /** Only of a token in the settings */
  savedAt: string | null;
}

export interface ChatStatus {
  /** Whether this server has the chat */
  available: boolean;
  /** Whether the user can log in to Claude too, so that they can chat */
  enabled: boolean;
  /** Those of new chats, in the language that the user is studying */
  settings: ChatSettings;
  language: { id: number; code: string; name: string } | null;
  usage: PlanUsage | null;
  login: ClaudeLogin | null;
}

/** What the server sends while Claude answers: one of these per line, as JSON */
export type ChatEvent =
  /** Also sent when joining an answer halfway: `reply` is what it has so far */
  // The first message gives a chat its title
  | { type: "start"; turn: ChatTurn; title: string }
  | { type: "delta"; text: string }
  | { type: "correction"; correction: Correction }
  | { type: "usage"; usage: PlanUsage }
  | { type: "done"; turn: ChatTurn };

export interface SuggestedReply {
  text: string;
  translation: string;
}

export const CHAT_LIMITS = {
  /** Characters in a message */
  message: 4_000,
  scenario: 500,
  title: 120,
  /** Characters that can be explained at once */
  selection: 1_500,
  question: 500,
  /** Earlier questions about an explanation that Claude gets with the next one */
  followUps: 10,
  /** Bytes of a picture, once the browser made it smaller */
  image: 3_000_000,
} as const;

/** Something in a lesson or a chat that Claude explained, and what was asked after that */
export interface Explanation {
  id: string;
  /** Empty if it started with a question */
  selection: string;
  /** The message that it's in. Null in lessons. */
  turnId: string | null;
  /** Where that is in the lesson or message, in characters */
  position: number;
  /** The first question is empty if there's a selection */
  exchanges: { question: string; explanation: string }[];
  createdAt: string;
}

export interface DiffPart {
  text: string;
  change: "same" | "added" | "removed";
}

/** The words that differ between two versions of a text */
export function diffWords(before: string, after: string): DiffPart[] {
  // With the spaces that follow, so that joining the parts gives the text
  const split = (text: string) => text.match(/\S+\s*|\s+/g) ?? [];
  const a = split(before);
  const b = split(after);
  const same = (i: number, j: number) => a[i].trimEnd() === b[j].trimEnd();

  // How many words a[i…] and b[j…] have in common, in order
  const common = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      common[i][j] = same(i, j)
        ? common[i + 1][j + 1] + 1
        : Math.max(common[i + 1][j], common[i][j + 1]);

  const parts: DiffPart[] = [];
  const add = (text: string, change: DiffPart["change"]) => {
    const last = parts.at(-1);
    if (last?.change === change) last.text += text;
    else parts.push({ text, change });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(i, j)) {
      add(b[j++], "same");
      i++;
    } else if (i < a.length && (j === b.length || common[i + 1][j] >= common[i][j + 1]))
      add(a[i++], "removed");
    else add(b[j++], "added");
  }
  return parts;
}
