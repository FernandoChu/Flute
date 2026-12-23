import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { EPub } from "epub2";
import SrtParser from "srt-parser-2";

export interface ParsedLesson {
  title: string;
  textContent: string;
}

/** Normalize newlines and drop invisible characters that would split words. */
function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00AD\u200B\uFEFF]/g, "")
    .trim();
}

export function parseTxt(buffer: Buffer, filename: string): ParsedLesson[] {
  const text = cleanText(buffer.toString("utf-8"));
  const title = filename.replace(/\.txt$/i, "");
  return [{ title, textContent: text }];
}

// Latin-1 letters and signs, in code point order from U+00A0
const LATIN1_ENTITIES =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(
    " ",
  );

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  lsquo: "‘",
  rsquo: "’",
  sbquo: "‚",
  ldquo: "“",
  rdquo: "”",
  bdquo: "„",
  lsaquo: "‹",
  rsaquo: "›",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  bull: "•",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  zwnj: "\u200C",
  zwj: "\u200D",
  OElig: "Œ",
  oelig: "œ",
  Scaron: "Š",
  scaron: "š",
  Yuml: "Ÿ",
  euro: "€",
  ...Object.fromEntries(
    LATIN1_ENTITIES.map((name, i) => [name, String.fromCodePoint(0xa0 + i)]),
  ),
};

/** Decode numeric entities and the common named ones, in a single pass. */
function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi,
    (match, hex?: string, dec?: string, name?: string) => {
      if (name) {
        return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match;
      }
      const code = hex ? parseInt(hex, 16) : Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    },
  );
}

const PARA = "\u0000P\u0000";
const LINE = "\u0000L\u0000";
// Escaped versions for use in regex
const PARA_RE = "\\u0000P\\u0000";
const LINE_RE = "\\u0000L\\u0000";

export function htmlToText(html: string): string {
  const text = html
    // Block-level closing tags → paragraph break marker
    .replace(
      /<\/(p|div|h[1-6]|blockquote|li|tr|dt|dd|section|article|figcaption|pre)>/gi,
      PARA,
    )
    // <br> → line break marker
    .replace(/<br\s*\/?>/gi, LINE)
    // Keep neighbouring table cells apart
    .replace(/<\/t[dh]>/gi, " ")
    // Strip remaining HTML tags
    .replace(/<[^>]+>/g, "");

  return cleanText(
    decodeEntities(text)
      // Collapse all whitespace (including source newlines) to single spaces
      .replace(/\s+/g, " ")
      // Any run of markers (with optional spaces) containing at least one PARA → paragraph break
      .replace(new RegExp(`(?:\\s*(?:${PARA_RE}|${LINE_RE})\\s*)*(?:\\s*${PARA_RE}\\s*)(?:\\s*(?:${PARA_RE}|${LINE_RE})\\s*)*`, "g"), "\n\n")
      // Remaining LINE markers → single newline
      .replace(new RegExp(`\\s*${LINE_RE}\\s*`, "g"), "\n"),
  );
}

export async function parseEpub(buffer: Buffer): Promise<ParsedLesson[]> {
  // epub2 requires a file path, so write buffer to a temp file
  const tempPath = join(tmpdir(), `flute-${randomUUID()}.epub`);
  writeFileSync(tempPath, buffer);

  try {
    const epub = await EPub.createAsync(tempPath);
    const lessons: ParsedLesson[] = [];

    for (const chapter of epub.flow) {
      if (!chapter.id) continue;
      try {
        const raw = await epub.getChapterAsync(chapter.id);
        const text = htmlToText(raw);
        if (text.length > 0) {
          const title = chapter.title || `Chapter ${lessons.length + 1}`;
          lessons.push({ title, textContent: text });
        }
      } catch {
        // Skip chapters that can't be read
      }
    }

    return lessons;
  } finally {
    try {
      unlinkSync(tempPath);
    } catch {
      // ignore cleanup errors
    }
  }
}

export function parseSrt(buffer: Buffer, filename: string): ParsedLesson[] {
  const parser = new SrtParser();
  const srtContent = cleanText(buffer.toString("utf-8"));
  const parsed = parser.fromSrt(srtContent);
  const text = parsed
    // Drop formatting such as <i> and {\\an8}
    .map((entry) => entry.text.replace(/<[^>]+>|\{\\[^}]*\}/g, "").trim())
    .filter(Boolean)
    .join("\n");
  const title = filename.replace(/\.srt$/i, "");
  return [{ title, textContent: text }];
}

export async function parseFile(
  buffer: Buffer,
  filename: string,
): Promise<ParsedLesson[]> {
  const ext = filename.toLowerCase().split(".").pop();

  switch (ext) {
    case "txt":
      return parseTxt(buffer, filename);
    case "epub":
      return parseEpub(buffer);
    case "srt":
      return parseSrt(buffer, filename);
    default:
      throw new Error(`Unsupported file type: .${ext}`);
  }
}
