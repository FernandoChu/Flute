import fs from "node:fs";
import path from "node:path";
import { DATABASE_FILE } from "../../db-path.js";

/**
 * The only account that can chat, or null when chatting is off. Everything that
 * Claude writes is counted towards one person's Claude plan, so it isn't for
 * other users.
 */
export function chatUsername(): string | null {
  return process.env.CHAT_USERNAME?.trim() || null;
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
 * paid API instead of the Claude plan.
 */
export function claudeSetup(): {
  executable: string;
  cwd: string;
  env: Record<string, string>;
} {
  const executable = process.env.CLAUDE_PATH || Bun.which("claude");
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

  const tokenFile = process.env.CLAUDE_TOKEN_FILE;
  if (tokenFile) {
    env.CLAUDE_CODE_OAUTH_TOKEN = fs.readFileSync(tokenFile, "utf8").trim();
    env.HOME = cwd;
    env.CLAUDE_CONFIG_DIR = path.join(cwd, "config");
  } else {
    // While developing: whoever is logged in to Claude Code on this computer
    passOn(["HOME", "USER", "CLAUDE_CONFIG_DIR"]);
  }
  return { executable, cwd, env };
}
