import { WordStatus } from "shared";
import {
  COL_WIDTH_VAR,
  FONT_FAMILY_FOR_BODY_FONT,
  useReaderSettings,
} from "../../hooks/useReaderSettings";

// Words with a status are written as [word, status]
const SAMPLE: (string | [string, WordStatus])[][] = [
  [
    "Op een ",
    ["koude", WordStatus.New],
    " ochtend in maart liep Anna langs de ",
    ["gracht", WordStatus.New],
    " naar haar ",
    ["werk", WordStatus.Learning1],
    ". Het water was stil en de ",
    ["huizen", WordStatus.Learning3],
    " spiegelden zich in het eerste ",
    ["licht", WordStatus.Learning4],
    ".",
  ],
  [
    "Bij de brug ",
    ["bleef", WordStatus.New],
    " ze even staan. Een oude man ",
    ["voerde", WordStatus.Learning2],
    " de eenden, zoals hij elke dag deed, en knikte haar vriendelijk toe.",
  ],
];

/** Shows what the reading appearance looks like, outside the reader */
export default function AppearanceSample() {
  const { settings } = useReaderSettings();
  return (
    <div className="rounded-[10px] border border-rule bg-paper px-8 py-6 max-lg:order-first max-sm:px-5">
      <div className="sans mb-3 text-[13px] text-ink-soft">Sample</div>
      <div
        lang="nl"
        data-status-viz={settings.statusViz}
        className="flex flex-col gap-3 hyphens-auto text-ink"
        style={{
          maxWidth: COL_WIDTH_VAR[settings.colWidth],
          fontFamily: FONT_FAMILY_FOR_BODY_FONT[settings.bodyFont],
          fontSize: settings.fontSize,
          lineHeight: settings.lineHeight,
          textAlign: settings.textAlign,
        }}
      >
        {SAMPLE.map((paragraph, i) => (
          <p key={i} className="m-0">
            {paragraph.map((part, j) =>
              typeof part === "string" ? (
                part
              ) : (
                <span
                  key={j}
                  data-word-token
                  data-word-status={part[1]}
                  className="cursor-default!"
                >
                  {part[0]}
                </span>
              ),
            )}
          </p>
        ))}
      </div>
    </div>
  );
}
