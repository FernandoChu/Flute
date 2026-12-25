import { useState } from "react";
import { CHAT_LIMITS } from "shared";
import Dialog, { labelClass } from "./Dialog";

const SCENARIOS = [
  { title: "At a café", scenario: "I order something to eat and drink in a busy café." },
  { title: "At the doctor's", scenario: "I don't feel well, and the doctor asks what's wrong." },
  { title: "Asking the way", scenario: "I'm lost in the city and ask someone for directions." },
  { title: "Viewing a room", scenario: "I'm viewing a room for rent and meet the landlord." },
  { title: "Meeting a neighbour", scenario: "I just moved in, and I meet my neighbour on the stairs." },
  { title: "A job interview", scenario: "I have an interview for a job that I'd like to have." },
];

export default function RolePlayDialog({
  onClose,
  onStart,
  pending,
}: {
  onClose: () => void;
  onStart: (scenario: string, title?: string) => void;
  pending: boolean;
}) {
  const [scenario, setScenario] = useState("");
  const chosen = SCENARIOS.find((s) => s.scenario === scenario);
  return (
    <Dialog
      eyebrow="Role-play"
      title="Set the scene."
      onClose={onClose}
      onSubmit={() => scenario.trim() && onStart(scenario.trim(), chosen?.title)}
    >
      <div className="mb-[18px] flex flex-wrap gap-2">
        {SCENARIOS.map((s) => (
          <button
            key={s.title}
            type="button"
            onClick={() => setScenario(s.scenario)}
            aria-pressed={s === chosen}
            className={`sans cursor-pointer rounded-full border px-3.5 py-2 text-[12px] ${
              s === chosen
                ? "border-ink bg-ink font-medium text-paper"
                : "border-rule bg-transparent text-ink-soft"
            }`}
          >
            {s.title}
          </button>
        ))}
      </div>
      <label className={labelClass} htmlFor="scenario">
        The situation
      </label>
      <textarea
        id="scenario"
        value={scenario}
        onChange={(e) => setScenario(e.target.value)}
        maxLength={CHAT_LIMITS.scenario}
        rows={3}
        placeholder="Choose one, or describe your own. You play yourself."
        className="input resize-y leading-normal"
      />
      <div className="mt-[18px] flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn">
          Cancel
        </button>
        <button type="submit" disabled={!scenario.trim() || pending} className="btn btn-primary">
          {pending ? "Starting…" : "Start"}
        </button>
      </div>
    </Dialog>
  );
}
