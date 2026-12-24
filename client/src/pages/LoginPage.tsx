import { useState } from "react";
import { Redirect } from "wouter";
import { useAuth } from "../hooks/useAuth";

function FluteMark({ size = 30 }: { size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
      }}
    >
      <div style={{ width: 2, height: size * 0.75, background: "var(--ink)", borderRadius: 2 }} />
      <div
        style={{
          position: "absolute",
          top: size * 0.22,
          left: size * 0.5 + 4,
          width: 5,
          height: 5,
          borderRadius: "50%",
          background: "var(--accent)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: size * 0.42,
          left: size * 0.5 + 4,
          width: 5,
          height: 5,
          borderRadius: "50%",
          border: "1.2px solid var(--ink)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: size * 0.62,
          left: size * 0.5 + 4,
          width: 5,
          height: 5,
          borderRadius: "50%",
          border: "1.2px solid var(--ink)",
        }}
      />
    </div>
  );
}

export default function LoginPage() {
  const { isLoggedIn, login, isLoggingIn } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  if (isLoggedIn) {
    return <Redirect to="/" />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        background: "var(--paper)",
        position: "relative",
        zIndex: 1,
      }}
    >
      {/* Left: brand pane */}
      <div
        style={{
          padding: "64px 72px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          borderRight: "1px solid var(--rule)",
          background: "var(--paper-deep)",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <FluteMark />
          <span
            className="display"
            style={{
              fontSize: 24,
              fontWeight: 500,
              letterSpacing: "-0.02em",
              color: "var(--ink)",
            }}
          >
            Flute
          </span>
        </div>

        <div style={{ position: "relative", zIndex: 2 }}>
          <div
            className="mono"
            style={{
              fontSize: 10,
              letterSpacing: "0.18em",
              color: "var(--ink-faint)",
              textTransform: "uppercase",
              marginBottom: 16,
            }}
          >
            A reading-first language app
          </div>
          <h1
            className="display"
            style={{
              margin: 0,
              fontSize: 68,
              fontWeight: 400,
              letterSpacing: "-0.025em",
              lineHeight: 1.02,
              color: "var(--ink)",
            }}
          >
            Read your way
            <br />
            <span style={{ fontStyle: "italic" }}>into</span> a language.
          </h1>
          <p
            style={{
              marginTop: 24,
              maxWidth: 440,
              fontSize: 17,
              lineHeight: 1.55,
              color: "var(--ink-soft)",
            }}
          >
            Import any text — a novel, a subtitle file — and learn by doing.
            Click words for instant translation, generate pronunciation for any
            word or sentence, and review with spaced repetition.{" "}
            <span style={{ fontStyle: "italic" }}>
              Learn by reading the texts you already love.
            </span>
          </p>
        </div>

        <div
          className="mono"
          style={{
            fontSize: 10,
            letterSpacing: "0.14em",
            color: "var(--ink-faint)",
            textTransform: "uppercase",
          }}
        >
          self-hosted · MIT
        </div>
      </div>

      {/* Right: login form */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 64,
        }}
      >
        <div style={{ width: "100%", maxWidth: 400 }}>
          <div
            className="mono"
            style={{
              fontSize: 10,
              letterSpacing: "0.18em",
              color: "var(--ink-faint)",
              textTransform: "uppercase",
              marginBottom: 10,
            }}
          >
            Sign in
          </div>
          <div
            className="display"
            style={{
              fontSize: 32,
              fontWeight: 500,
              letterSpacing: "-0.02em",
              marginBottom: 28,
              color: "var(--ink)",
            }}
          >
            Who's reading?
          </div>

          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: 10 }}
          >
            <input
              type="text"
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              aria-label="Username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className="input"
              style={{ padding: "12px 14px", fontSize: 14 }}
              autoFocus
              required
            />
            <input
              type="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              aria-label="Password"
              autoComplete="current-password"
              className="input"
              style={{ padding: "12px 14px", fontSize: 14 }}
              required
            />
            <button
              type="submit"
              disabled={isLoggingIn}
              className="btn btn-primary sans"
              style={{ padding: "12px 20px" }}
            >
              {isLoggingIn ? "Signing in…" : "Sign in"}
            </button>
          </form>

          {error && (
            <p
              className="mono"
              style={{
                marginTop: 14,
                fontSize: 12,
                color: "var(--accent)",
                letterSpacing: "0.04em",
              }}
            >
              {error}
            </p>
          )}

          <p
            style={{
              marginTop: 24,
              fontSize: 13,
              lineHeight: 1.5,
              color: "var(--ink-faint)",
            }}
          >
            Accounts and passwords are set on the server, with{" "}
            <code className="mono" style={{ fontSize: 12 }}>
              bun run user
            </code>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
