import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CHAT_LIMITS } from "shared";
import { apiFetch } from "../../lib/api";
import { shrinkPicture, type Message } from "../../lib/chat-draft";
import { useIsOffline } from "../../lib/offline/connection";
import { isTouch } from "../../lib/touch";
import { useToast } from "../Toast";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** A bit more than one line */
const ONE_LINE_PX = 50;

const button =
  "flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border-0 bg-transparent p-0 text-ink-soft hover:text-ink";

/** Where messages to Claude are written */
export default function Composer({
  text,
  onTextChange,
  picture,
  onPictureChange,
  onSend,
  onStop,
  placeholder,
  label = "Your message",
  maxLength = CHAT_LIMITS.message,
  busy = false,
  autoFocus = false,
  pickPicture,
  onSettings,
}: {
  text: string;
  onTextChange: (text: string) => void;
  picture?: string;
  /** Without this, there's only text */
  onPictureChange?: (picture: string | undefined) => void;
  onSend: (message: Message) => void;
  /** Given while Claude is answering */
  onStop?: () => void;
  placeholder: string;
  label?: string;
  maxLength?: number;
  /** A message can be written, but not sent */
  busy?: boolean;
  autoFocus?: boolean;
  /** Gets a function that opens the choice of pictures */
  pickPicture?: (pick: () => void) => void;
  /** Where there's no room to always show the settings */
  onSettings?: () => void;
}) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const offline = useIsOffline();
  const { toast } = useToast();
  const canSend = !busy && !onStop && !offline && (!!text.trim() || !!picture);

  // It's known from the last request, and nothing else on the page makes any
  useEffect(() => {
    if (!offline) return;
    const check = () => void apiFetch("/chats/status").catch(() => {});
    const timer = setInterval(check, 5000);
    window.addEventListener("online", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", check);
    };
  }, [offline]);

  /** Longer text gets the full width, with the buttons below it */
  const [long, setLong] = useState(false);

  // As high as its text
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    // It stays like that until it's empty, or it could go back and forth
    if (!text) setLong(false);
    else if (el.scrollHeight > ONE_LINE_PX) setLong(true);
  }, [text, long]);

  useEffect(() => {
    // It would open the keyboard
    if (autoFocus && !isTouch()) textRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => pickPicture?.(() => fileRef.current?.click()), [pickPicture]);

  const addPicture = async (file: Blob | undefined) => {
    if (!file || !onPictureChange) return;
    try {
      onPictureChange(await shrinkPicture(file));
      if (!isTouch()) textRef.current?.focus();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const send = () => {
    if (canSend) onSend({ text: text.trim(), picture });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="composer rounded-[10px] border border-rule bg-paper-sunk p-[3px] focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-wash)]"
    >
      {picture && (
        <div className="relative m-2 inline-block">
          <img
            src={picture}
            alt="The picture to send"
            className="block max-h-28 rounded-md border border-rule"
          />
          <button
            type="button"
            onClick={() => onPictureChange?.(undefined)}
            aria-label="Remove picture"
            className="absolute -right-2.5 -top-2.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-rule bg-paper p-0 text-[16px] leading-none text-ink"
          >
            ×
          </button>
        </div>
      )}
      <div className={`flex items-end ${long ? "flex-wrap justify-end" : ""}`}>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            addPicture(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {onPictureChange && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Add a picture"
            title="Add a picture"
            className={`${button} ${long ? "mr-auto" : ""}`}
          >
            <Icon>
              <path d="M4 7.5A1.5 1.5 0 0 1 5.5 6H8l1.5-2h5L16 6h2.5A1.5 1.5 0 0 1 20 7.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
              <circle cx="12" cy="12.5" r="3.5" />
            </Icon>
          </button>
        )}
        <textarea
          ref={textRef}
          value={text}
          rows={1}
          maxLength={maxLength}
          onChange={(e) => onTextChange(e.target.value)}
          onPaste={(e) => {
            const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
            if (!file) return;
            e.preventDefault();
            addPicture(file);
          }}
          onKeyDown={(e) => {
            // Enter can also end a word, for example in Japanese. Keyboards on
            // touchscreens have no other key for a new line.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || isTouch()) return;
            e.preventDefault();
            send();
          }}
          placeholder={offline ? "You're offline" : placeholder}
          aria-label={label}
          className={`sans nice-scroll min-h-10 min-w-0 resize-none border-0 bg-transparent py-2 text-[15px] leading-6 text-ink ${
            long ? "order-first basis-full px-2.5" : `flex-1 ${onPictureChange ? "px-1.5" : "px-2.5"}`
          }`}
        />
        {onSettings && (
          <button
            type="button"
            onClick={onSettings}
            aria-label="Chat settings"
            title="Chat settings"
            className={`${button} lg:hidden`}
          >
            <Icon>
              <path d="M4 8h9.5M18.5 8H20M4 16h1.5M10.5 16H20" />
              <circle cx="16" cy="8" r="2.5" />
              <circle cx="8" cy="16" r="2.5" />
            </Icon>
          </button>
        )}
        {onStop ? (
          <button type="button" onClick={onStop} aria-label="Stop" title="Stop" className={button}>
            <span className="block h-3 w-3 rounded-[2px] bg-ink" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send"
            title="Send"
            className="btn btn-primary h-10 w-10 shrink-0 rounded-[7px]! p-0!"
          >
            <Icon>
              <path d="M12 19V5M6 11l6-6 6 6" />
            </Icon>
          </button>
        )}
      </div>
    </form>
  );
}
