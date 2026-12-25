import { useIsOffline } from "../../lib/offline/connection";
import { useCopyStatus } from "../../lib/offline/copy";
import { useUnsentCount } from "../../lib/offline/changes";

const isAppleTouch =
  /iPhone|iPad/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = matchMedia("(display-mode: standalone)").matches;

function formatTime(time: number): string {
  const date = new Date(time);
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday
    ? `today at ${date.toLocaleTimeString([], { timeStyle: "short" })}`
    : date.toLocaleDateString([], { dateStyle: "medium" });
}

/** What is kept on this device */
export default function OfflineSettings() {
  const status = useCopyStatus();
  const unsent = useUnsentCount();
  const offline = useIsOffline();

  if (!("serviceWorker" in navigator))
    return (
      <p className="m-0 text-ink-soft">
        Offline reading needs a secure address, one that starts with https.
      </p>
    );

  if (!status) return null;
  const count = status.lessons;
  return (
    <div className="flex flex-col gap-2 text-ink-soft">
      <p className="m-0 text-ink" role="status">
        {status.savedAt
          ? `${count} ${count === 1 ? "chapter" : "chapters"} saved on this device, last updated ${formatTime(status.savedAt)}.`
          : status.updating
            ? "Saving your chapters on this device…"
            : "Nothing is saved on this device yet."}
      </p>
      {offline && unsent > 0 && (
        <p className="m-0">
          {unsent === 1 ? "1 change" : `${unsent} changes`} will be sent when you're
          online again.
        </p>
      )}
      {isAppleTouch && !isInstalled && (
        <p className="m-0">
          Add Flute to the Home Screen, with the share button in Safari. Otherwise
          the chapters are deleted after a week without use.
        </p>
      )}
      <p className="m-0">Signing out removes them from this device.</p>
    </div>
  );
}
