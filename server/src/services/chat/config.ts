import fs from "node:fs";
import path from "node:path";
import { DATABASE_FILE } from "../../db-path.js";

/** Claude Code on this computer. Without it, chatting is off. */
export function findClaude(): string | null {
  return process.env.CLAUDE_PATH || Bun.which("claude", { PATH: process.env.PATH });
}

/** What Claude's process needs to run and reach the internet */
const PASSED_ON = [
  "PATH",
  "LANG",
  "LC_ALL",
  "TZ",
  "TMPDIR",
  "SSL_CERT_FILE",
  "NIX_SSL_CERT_FILE",
  "NODE_EXTRA_CA_CERTS",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
];

/**
 * How to start Claude. Its process only gets the variables listed here. So it
 * doesn't see Flute's secrets, and no `ANTHROPIC_API_KEY` can make it use the
 * paid API instead of the Claude plan. Each user has a folder for what Claude
 * Code saves.
 *
 * Without a `token`, it uses the login of Claude Code on this computer.
 */
export function claudeSetup(
  userId: string,
  token: string | undefined,
): {
  executable: string;
  cwd: string;
  env: Record<string, string>;
} {
  const executable = findClaude();
  if (!executable) throw new Error("Claude Code isn't installed. Set CLAUDE_PATH.");

  const cwd = process.env.CHAT_DIR
    ? path.resolve(process.env.CHAT_DIR)
    : path.join(path.dirname(DATABASE_FILE), "claude");
  fs.mkdirSync(cwd, { recursive: true, mode: 0o700 });

  const env: Record<string, string> = {
    DISABLE_AUTOUPDATER: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
  const passOn = (names: string[]) => {
    for (const name of names) if (process.env[name]) env[name] = process.env[name];
  };
  passOn(PASSED_ON);

  if (token) {
    env.CLAUDE_CODE_OAUTH_TOKEN = token;
    env.HOME = path.join(cwd, userId);
    env.CLAUDE_CONFIG_DIR = path.join(env.HOME, "config");
    fs.mkdirSync(env.HOME, { recursive: true, mode: 0o700 });
  } else {
    passOn(["HOME", "USER", "CLAUDE_CONFIG_DIR"]);
  }
  return { executable, cwd, env };
}
