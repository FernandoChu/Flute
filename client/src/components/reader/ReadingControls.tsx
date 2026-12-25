import { useRef, type Ref, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import ReadingAppearance, { ReadingAppearanceTitle } from "../ReadingAppearance";
import SidePanel from "../SidePanel";
import { EXPLANATIONS_PANEL_ID } from "./ExplanationsPanel";
import { CHAT_ICON } from "../NavBar";
import { useShortcut } from "../../hooks/useKeybindings";

interface Props {
  toolsSlot: HTMLElement | null;
  currentPage: number;
  totalPages: number;
  onGoToPage: (page: number) => void;
  translationsShown: boolean;
  onToggleTranslations: () => void;
  /** Not given when there are none */
  onClearTranslations?: () => void;
  appearanceOpen: boolean;
  onAppearanceOpenChange: (open: boolean) => void;
  /** Opens the panel about the lesson */
  about?: { open: boolean; onToggle: () => void; ref: Ref<HTMLButtonElement> };
}

const EYE =
  "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z";

function Icon({ d }: { d: string }) {
  return (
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
      <path d={d} />
    </svg>
  );
}

const barItem =
  "sans relative flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 border-0 bg-transparent p-0 text-[11px] text-ink-soft no-underline";
const topButton =
  "flex h-10 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border-0 p-0 text-ink";

/**
 * What the reader adds to the navigation: a few controls in the bar at the top
 * or, on phones, a bar that takes the place of the tabs. Both open a panel with
 * the settings that all lessons share.
 */
export default function ReadingControls({
  toolsSlot,
  currentPage,
  totalPages,
  onGoToPage,
  translationsShown,
  onToggleTranslations,
  onClearTranslations,
  appearanceOpen,
  onAppearanceOpenChange,
  about,
}: Props) {
  const openerRef = useRef<HTMLButtonElement>(null);
  const eyeLabel = translationsShown ? "Hide translations" : "Show translations";
  const eye = <Icon d={translationsShown ? EYE : EYE + "M4 4l16 16"} />;

  const explainKey = useShortcut("explain");
  const toggleAppearance = (e: React.MouseEvent<HTMLButtonElement>) => {
    openerRef.current = e.currentTarget;
    onAppearanceOpenChange(!appearanceOpen);
  };

  return (
    <>
      {toolsSlot &&
        createPortal(
          <div className="flex items-center gap-1">
            {about && (
              <button
                ref={about.ref}
                onClick={about.onToggle}
                aria-label="About this chapter"
                title={
                  explainKey
                    ? `About this chapter (${explainKey.toUpperCase()} explains what you select)`
                    : "About this chapter"
                }
                aria-expanded={about.open}
                aria-controls={EXPLANATIONS_PANEL_ID}
                className={`${topButton} ${about.open ? "bg-paper-sunk" : "bg-transparent"}`}
              >
                <Icon d={CHAT_ICON} />
              </button>
            )}
            <button
              onClick={onToggleTranslations}
              aria-label={eyeLabel}
              title={eyeLabel}
              className={`${topButton} bg-transparent`}
            >
              {eye}
            </button>
            <button
              onClick={toggleAppearance}
              aria-label="Reading appearance"
              title="Reading appearance"
              aria-expanded={appearanceOpen}
              className={`${topButton} display text-[19px] font-medium ${
                appearanceOpen ? "bg-paper-sunk" : "bg-transparent"
              }`}
            >
              Aa
            </button>
            <span className="ml-2 h-6 w-px bg-rule" />
          </div>,
          toolsSlot,
        )}

      {createPortal(
        <nav
          aria-label="Reading"
          className="tab-bar fixed inset-x-0 bottom-0 z-40 flex h-[var(--bottom-bar)] border-t border-rule bg-paper-deep pb-[env(safe-area-inset-bottom)] sm:hidden"
        >
          <Link href="/" className={barItem}>
            <Icon d="M19 12H5M11 6l-6 6 6 6" />
            Library
          </Link>
          {about ? (
            <button
              onClick={about.onToggle}
              aria-expanded={about.open}
              aria-controls={EXPLANATIONS_PANEL_ID}
              className={`${barItem} ${about.open ? "font-semibold text-accent!" : ""}`}
            >
              <Icon d={CHAT_ICON} />
              Explanations
            </button>
          ) : (
            <label
              className={`${barItem} has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent`}
            >
              <span className="text-[15px] font-semibold leading-[22px] text-ink">
                {currentPage + 1} / {totalPages}
              </span>
              Page
              <select
                value={currentPage}
                onChange={(e) => onGoToPage(Number(e.target.value))}
                disabled={totalPages < 2}
                aria-label="Go to page"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              >
                {Array.from({ length: totalPages }, (_, i) => (
                  <option key={i} value={i}>
                    Page {i + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            onClick={onToggleTranslations}
            aria-label={eyeLabel}
            className={barItem}
          >
            {eye}
            Translations
          </button>
          <button
            onClick={toggleAppearance}
            aria-expanded={appearanceOpen}
            className={`${barItem} ${
              appearanceOpen ? "font-semibold text-accent!" : ""
            }`}
          >
            <span className="display text-[19px] font-medium leading-[22px]">
              Aa
            </span>
            Appearance
          </button>
        </nav>,
        document.body,
      )}

      {appearanceOpen && (
        <AppearancePanel
          openerRef={openerRef}
          onClose={() => onAppearanceOpenChange(false)}
          onClearTranslations={onClearTranslations}
        />
      )}
    </>
  );
}

function AppearancePanel({
  openerRef,
  onClose,
  onClearTranslations,
}: {
  openerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onClearTranslations?: () => void;
}) {
  return (
    <SidePanel
      label="Reading appearance"
      title={<ReadingAppearanceTitle />}
      openerRef={openerRef}
      onClose={onClose}
    >
      <ReadingAppearance className="sm:max-lg:grid-cols-2" />
      <div className="sans mt-3.5 flex items-center justify-between gap-3 border-t border-rule pt-3.5 text-[13px] text-ink-soft">
        Translations in this chapter
        <button
          onClick={onClearTranslations}
          disabled={!onClearTranslations}
          className="btn"
        >
          Clear all
        </button>
      </div>
    </SidePanel>
  );
}
