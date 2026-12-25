import type { PlanLimit, PlanUsage as Usage } from "shared";

/** For example "18:00", or "Wed 18:00" when that isn't today */
export function formatReset(date: string): string {
  const reset = new Date(date);
  const today = reset.toDateString() === new Date().toDateString();
  return reset.toLocaleString(undefined, {
    ...(!today && { weekday: "short" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

function Limit({ label, limit }: { label: string; limit: PlanLimit }) {
  const percent = Math.min(100, Math.round(limit.used * 100));
  return (
    <div>
      <div className="mono flex justify-between gap-2 text-[11px] text-ink-faint">
        <span>{label}</span>
        <span>
          {percent}%{limit.resetsAt && ` · resets ${formatReset(limit.resetsAt)}`}
        </span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-paper-sunk">
        <div
          className={`h-full rounded-full ${percent >= 80 ? "bg-accent" : "bg-ink-faint"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/** How much of the Claude plan is used, also outside of Flute */
export default function PlanUsage({ usage }: { usage: Usage | null }) {
  if (!usage?.fiveHour && !usage?.sevenDay) return null;
  return (
    <div className="flex flex-col gap-3">
      {usage.fiveHour && <Limit label="5 hours" limit={usage.fiveHour} />}
      {usage.sevenDay && <Limit label="Week" limit={usage.sevenDay} />}
    </div>
  );
}
