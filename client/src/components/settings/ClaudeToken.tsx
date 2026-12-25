import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ClaudeLogin } from "shared";
import { CHAT_STATUS_KEY, useChatStatus } from "../../hooks/useChatStatus";
import { apiFetch } from "../../lib/api";
import { useToast } from "../Toast";

function describe({ from, savedAt }: ClaudeLogin): string {
  if (from === "computer")
    return "The login of Claude Code on this computer. A token that you save here is used instead.";
  const date = new Date(savedAt!).toLocaleDateString(undefined, { dateStyle: "long" });
  return `Saved on ${date}. Tokens last a year.`;
}

/** The token that lets the user chat, with their own Claude plan */
export default function ClaudeToken() {
  const { login } = useChatStatus();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [token, setToken] = useState("");

  const send = (path: string, method: string) =>
    apiFetch(`/chats/token${path}`, {
      method,
      body: method === "DELETE" ? undefined : JSON.stringify({ token }),
    });
  const test = useMutation({ mutationFn: () => send("/test", "POST") });
  const change = useMutation({
    mutationFn: (method: "PUT" | "DELETE") => send("", method),
    onSuccess: (_, method) => {
      if (method === "PUT") {
        setToken("");
        test.reset();
      }
      return queryClient.invalidateQueries({ queryKey: CHAT_STATUS_KEY });
    },
    onError: (err) => toast(err.message, "error"),
  });
  const busy = test.isPending || change.isPending;

  return (
    <>
      {login && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-rule bg-paper-sunk px-3.5 py-2.5">
          <div className="min-w-0">
            <span className="sans text-[13px] font-medium text-ink">Claude</span>
            <span className="mono ml-2.5 text-[10px] uppercase tracking-[0.08em] text-success">
              Configured
            </span>
            <div className="sans mt-1 text-[12px] text-ink-faint">{describe(login)}</div>
          </div>
          {login.from === "settings" && (
            <button
              onClick={() => change.mutate("DELETE")}
              disabled={busy}
              className="btn btn-ghost shrink-0 text-accent!"
            >
              Remove
            </button>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (token.trim() && !busy) change.mutate("PUT");
        }}
        className="rounded-md border border-rule bg-paper-sunk p-3.5"
      >
        <label
          htmlFor="claude-token"
          className="mono mb-2 block text-[10px] uppercase tracking-[0.1em] text-ink-faint"
        >
          {login?.from === "settings" ? "New token" : "Token"}
        </label>
        <input
          id="claude-token"
          type="password"
          autoComplete="off"
          value={token}
          disabled={busy}
          onChange={(e) => {
            setToken(e.target.value);
            test.reset();
          }}
          placeholder="Paste the token"
          className="input"
        />
        {(test.isSuccess || test.isError) && (
          <div
            role="status"
            className={`mono mt-2.5 rounded-[5px] px-3 py-2 text-[11px] ${
              test.isSuccess
                ? "bg-[oklch(0.94_0.06_150)] text-[oklch(0.3_0.1_150)]"
                : "bg-accent-wash text-accent"
            }`}
          >
            {test.isSuccess ? "✓ Claude accepts this token." : test.error.message}
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => test.mutate()}
            disabled={!token.trim() || busy}
            className="btn"
          >
            {test.isPending ? "Testing…" : "Test"}
          </button>
          <button disabled={!token.trim() || busy} className="btn btn-primary">
            {change.isPending && change.variables === "PUT" ? "Saving…" : "Save token"}
          </button>
        </div>
      </form>
    </>
  );
}
