import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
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

const square = "btn h-10 w-10 shrink-0 p-0!";

/** Where messages to Claude are written */
export default function Composer({
  text,
  onTextChange,
  picture,
  onPictureChange,
  onSend,
  onStop,
  placeholder,
  rows = 1,
  busy = false,
  autoFocus = false,
  pickPicture,
}: {
  text: string;
  onTextChange: (text: string) => void;
  picture: string | undefined;
  onPictureChange: (picture: string | undefined) => void;
  onSend: (message: Message) => void;
  /** Given while Claude is answering */
  onStop?: () => void;
  placeholder: string;
  rows?: number;
  /** A message can be written, but not sent */
  busy?: boolean;
  autoFocus?: boolean;
  /** Gets a function that opens the choice of pictures */
  pickPicture?: (pick: () => void) => void;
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

  // As high as its text
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 180)}px`;
  }, [text]);

  useEffect(() => {
    // It would open the keyboard
    if (autoFocus && !isTouch()) textRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => pickPicture?.(() => fileRef.current?.click()), [pickPicture]);

  const addPicture = async (file: Blob | undefined) => {
    if (!file) return;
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
    >
      {picture && (
        <div className="relative mb-2 inline-block">
          <img
            src={picture}
            alt="The picture to send"
            className="block max-h-28 rounded-md border border-rule"
          />
          <button
            type="button"
            onClick={() => onPictureChange(undefined)}
            aria-label="Remove picture"
            className="tap absolute -right-2.5 -top-2.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-rule bg-paper p-0 text-[16px] leading-none text-ink"
          >
            ×
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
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
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label="Add a picture"
          title="Add a picture"
          className={square}
        >
          <Icon>
            <path d="M4 7.5A1.5 1.5 0 0 1 5.5 6H8l1.5-2h5L16 6h2.5A1.5 1.5 0 0 1 20 7.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
            <circle cx="12" cy="12.5" r="3.5" />
          </Icon>
        </button>
        <textarea
          ref={textRef}
          value={text}
          rows={rows}
          maxLength={CHAT_LIMITS.message}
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
          placeholder={offline ? "You're offline. Claude needs a connection." : placeholder}
          aria-label="Your message"
          className="input nice-scroll min-h-10 min-w-0 flex-1 resize-none text-[15px]! leading-normal"
        />
        {onStop ? (
          <button type="button" onClick={onStop} aria-label="Stop" title="Stop" className={square}>
            <span className="block h-3 w-3 rounded-[2px] bg-ink" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send"
            title="Send"
            className={`${square} btn-primary`}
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
