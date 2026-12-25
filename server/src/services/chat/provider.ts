import type { ZodRawShape, ZodType } from "zod";
import type { ChatError, ChatErrorCode, ChatModel, PlanUsage } from "shared";
import { ClaudeProvider } from "./claude.provider.js";

export interface Picture {
  data: Buffer;
  type: "image/jpeg" | "image/png" | "image/webp";
}

/** Something that Claude can look up during a conversation */
export interface ChatTool {
  name: string;
  description: string;
  input: ZodRawShape;
  run: (input: Record<string, unknown>) => string;
}

export interface PastTurn {
  text: string;
  reply: string;
  picture?: Picture;
}

export interface ReplyRequest {
  chatId: string;
  /** Changes when the instructions or tools of the chat do */
  key: string;
  model: ChatModel;
  turnId: string;
  /** The turn before this one */
  previousTurnId: string | null;
  text: string;
  picture?: Picture;
  /**
   * Only needed when the provider doesn't have the conversation at hand, such as
   * after a restart.
   */
  context: () => { instructions: string; tools: ChatTool[]; history: PastTurn[] };
}

export interface Question<T> {
  model: ChatModel;
  instructions: string;
  text: string;
  answer: ZodType<T>;
}

export interface ChatProvider {
  /**
   * The next message of a conversation. One at a time. Throws a ChatFailure, or
   * the signal's reason when it was stopped.
   */
  reply(
    request: ReplyRequest,
    onText: (text: string) => void,
    signal: AbortSignal,
  ): Promise<string>;
  /** Something that isn't part of a conversation */
  ask<T>(question: Question<T>): Promise<T>;
  /** How much of the plan is used, as far as it's known */
  usage(): PlanUsage | null;
  /** Forget a conversation, or all of them */
  close(chatId?: string): void;
}

export class ChatFailure extends Error {
  constructor(
    readonly code: ChatErrorCode,
    message: string,
    readonly resetsAt: Date | null = null,
  ) {
    super(message);
  }

  toJSON(): ChatError {
    return {
      code: this.code,
      message: this.message,
      resetsAt: this.resetsAt?.toISOString() ?? null,
    };
  }

  static from(err: unknown): ChatFailure {
    if (err instanceof ChatFailure) return err;
    console.error("[CHAT]", err);
    return new ChatFailure("CLAUDE_FAILED", "Claude couldn't answer. Try again.");
  }
}

let provider: ChatProvider | null = null;

export function getProvider(): ChatProvider {
  return (provider ??= new ClaudeProvider());
}

/** For tests */
export function setProvider(other: ChatProvider): void {
  provider = other;
}

export function closeProvider(): void {
  provider?.close();
}
