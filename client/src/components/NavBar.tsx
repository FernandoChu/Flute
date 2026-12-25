import type { Ref } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "../hooks/useAuth";
import { useChatStatus } from "../hooks/useChatStatus";
import { useDueCount } from "../hooks/useDueCount";
import { useIsOffline } from "../lib/offline/connection";
import Menu from "./Menu";
import { useToast } from "./Toast";

function FluteMark({ size = 26 }: { size?: number }) {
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
      <div
        style={{
          width: 2,
          height: size * 0.75,
          background: "var(--ink)",
          borderRadius: 2,
        }}
      />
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

/** A speech bubble */
export const CHAT_ICON =
  "M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H12l-4.5 4v-4h-2A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z";

const NAV = [
  {
    key: "library",
    label: "Library",
    href: "/",
    icon: "M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zm0 0V19",
  },
  {
    key: "review",
    label: "Review",
    href: "/review",
    icon: "M8 4h10a2 2 0 0 1 2 2v10M6 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z",
  },
  {
    key: "chat",
    label: "Chat",
    href: "/chat",
    icon: CHAT_ICON,
  },
  {
    key: "vocabulary",
    label: "Vocabulary",
    href: "/vocabulary",
    icon: "M4 6h16M4 12h16M4 18h10",
  },
  {
    key: "settings",
    label: "Settings",
    href: "/settings",
    icon: "M4 8h9m4 0h3M4 16h3m4 0h9M15 6v4M9 14v4",
  },
];

function isActivePath(pathname: string, href: string, key: string): boolean {
  if (key === "library")
    return (
      pathname === "/" ||
      pathname.startsWith("/reader") ||
      pathname.startsWith("/collection")
    );
  return pathname.startsWith(href);
}

/** Only users with a Claude token can chat */
function useNav() {
  const { enabled } = useChatStatus();
  return enabled ? NAV : NAV.filter((n) => n.key !== "chat");
}

const dueLabel = (due: number) =>
  `Review, ${due} ${due === 1 ? "card" : "cards"} due`;
const shortCount = (count: number) => (count > 99 ? "99+" : count);

/** Navigation for phones, at the bottom of the screen */
export function TabBar() {
  const [location] = useLocation();
  const nav = useNav();
  const dueCount = useDueCount();
  return (
    <nav className="tab-bar fixed inset-x-0 bottom-0 z-40 flex h-[var(--bottom-bar)] border-t border-rule bg-paper-deep pb-[env(safe-area-inset-bottom)] sm:hidden">
      {nav.map((n) => {
        const active = isActivePath(location, n.href, n.key);
        const due = n.key === "review" ? dueCount : 0;
        return (
          <Link
            key={n.key}
            href={n.href}
            aria-current={active ? "page" : undefined}
            aria-label={due > 0 ? dueLabel(due) : undefined}
            className={`sans relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] no-underline ${
              active ? "font-semibold text-accent" : "text-ink-soft"
            }`}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d={n.icon} />
            </svg>
            {n.label}
            {due > 0 && (
              <span className="mono absolute left-1/2 top-1.5 ml-3.5 text-[10px] font-medium leading-none text-ink-soft">
                {shortCount(due)}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export default function NavBar({
  readingToolsRef,
}: {
  /** Where the reader puts its controls */
  readingToolsRef: Ref<HTMLDivElement>;
}) {
  const { username, logout } = useAuth();
  const { toast } = useToast();
  const [location, navigate] = useLocation();
  const nav = useNav();
  const dueCount = useDueCount();
  const offline = useIsOffline();

  return (
    <header className="hidden sm:block sticky top-[env(safe-area-inset-top)] z-40 border-b border-rule bg-paper/85 backdrop-blur-[10px]">
      <div className="mx-auto flex h-[58px] max-w-[1400px] items-center gap-7 px-8 max-lg:gap-3 max-lg:px-5">
        <button
          onClick={() => navigate("/")}
          className="flex cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-ink"
        >
          <FluteMark />
          <span className="display text-[22px] font-medium tracking-[-0.02em]">
            Flute
          </span>
        </button>

        <nav className="ml-3 flex gap-1">
          {nav.map((n) => {
            const active = isActivePath(location, n.href, n.key);
            const due = n.key === "review" ? dueCount : 0;
            return (
              <button
                key={n.key}
                aria-label={due > 0 ? dueLabel(due) : undefined}
                onClick={() => navigate(n.href)}
                className="sans relative cursor-pointer rounded-md border-0 bg-transparent px-3.5 py-2 text-[13px] max-lg:px-2.5 tracking-[0.005em]"
                style={{
                  fontWeight: active ? 600 : 450,
                  color: active ? "var(--ink)" : "var(--ink-soft)",
                }}
              >
                {n.label}
                {due > 0 && (
                  <span className="mono ml-1.5 text-[11px] font-normal text-ink-faint">
                    {shortCount(due)}
                  </span>
                )}
                {active && (
                  <span className="absolute inset-x-3.5 -bottom-0.5 h-0.5 max-lg:inset-x-2.5 rounded-[2px] bg-ink" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex-1" />

        <div ref={readingToolsRef} className="contents" />

        {offline && (
          <span className="sans text-[12px] text-ink-faint" role="status">
            Offline
          </span>
        )}

        <Menu
          label="Account"
          heading={`Signed in as ${username}`}
          items={[
            {
              label: "Sign out",
              onClick: () => {
                logout().catch(() =>
                  toast("Couldn't sign out. Try again.", "error"),
                );
              },
            },
          ]}
        >
          <span className="mono text-[11px] tracking-[0.05em] max-lg:hidden">{username}</span>
          <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full border border-rule bg-accent-wash font-display text-[13px] font-semibold text-accent">
            {(username ?? "?").charAt(0).toUpperCase()}
          </span>
        </Menu>
      </div>
    </header>
  );
}
