import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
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

interface EpubFile {
  href: string;
  /** What is inside <body> */
  html: string;
}

interface TocEntry {
  title: string;
  /** Path in the epub, with the place in the file after a "#" */
  href: string;
}

const BLOCK_TAG =
  /<\/?(?:p|div|h[1-6]|blockquote|[ou]l|li|table|tr|dl|dt|dd|section|article|header|figure|figcaption|pre|body)\b[^>]*>/gi;

/** Text above the place of a chapter, such as its number, belongs to it if it's shorter */
const MAX_TEXT_ABOVE = 100;

/** Read the table of contents, in the format of EPUB 2 (ncx) or 3 (nav) */
export function parseToc(source: string, path: string): TocEntry[] {
  const xml = source.replace(/<!--[\s\S]*?-->/g, "");
  const nav = /<nav\b[^>]*epub:type\s*=\s*["'][^"']*\btoc\b[\s\S]*?<\/nav>/i.exec(xml)?.[0];
  const entries = nav
    ? nav.matchAll(/<a\b[^>]*?\shref\s*=\s*(["'])(?<href>.*?)\1[^>]*>(?<title>[\s\S]*?)<\/a>/gi)
    : // Leave out the list of pages, which looks the same
      xml.replace(/<(\w+:)?pageList\b[\s\S]*?<\/\1pageList>/gi, "").matchAll(
        /<(?:\w+:)?navLabel\b[^>]*>(?<title>[\s\S]*?)<\/(?:\w+:)?navLabel>\s*<(?:\w+:)?content\b[^>]*?\ssrc\s*=\s*(["'])(?<href>.*?)\2/gi,
      );
  return [...entries].map(({ groups }) => ({
    title: htmlToText(groups!.title).replace(/\s+/g, " "),
    href: posix.join(posix.dirname(path), decodeUri(decodeEntities(groups!.href))),
  }));
}

function decodeUri(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch {
    return uri;
  }
}

/** Where in a file a chapter starts, or undefined if the file doesn't have that place */
function findPlace(html: string, id: string): number | undefined {
  if (!id) return 0;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = new RegExp(`<[^>]*\\s(?:id|name)\\s*=\\s*(["'])${escaped}\\1[^>]*>`, "i").exec(html);
  if (!tag) return undefined;
  // Don't cut a heading or paragraph in two
  const above = html.slice(0, tag.index);
  const block = [...above.matchAll(BLOCK_TAG)].at(-1);
  let place = tag.index;
  if (block && !tag[0].match(BLOCK_TAG))
    place = block.index + (block[0].startsWith("</") ? block[0].length : 0);
  return htmlToText(html.slice(0, place)).length < MAX_TEXT_ABOVE ? 0 : place;
}

/** The first line, shortened if it's too long for a title */
function titleFromText(text: string): string {
  const line = text.split("\n", 1)[0];
  return line.length <= 80 ? line : `${line.slice(0, 60).replace(/\s+\S*$/, "")}…`;
}

/**
 * Make a lesson of each chapter in the table of contents. A chapter can cover
 * several files, or start in the middle of one. Files before the first chapter,
 * or all of them without a table of contents, are lessons of their own.
 */
export function splitChapters(files: EpubFile[], toc: TocEntry[]): ParsedLesson[] {
  const starts = files.map(() => new Map<number, string[]>());
  for (const { title, href } of toc) {
    const [path, id = ""] = href.split(/#(.*)/s);
    const file = files.findIndex((f) => f.href === path);
    if (file < 0 || !title) continue;
    const place = findPlace(files[file].html, id) ?? 0;
    const titles = starts[file].get(place) ?? [];
    if (!titles.includes(title)) starts[file].set(place, [...titles, title]);
  }
  // With a single entry, such as "Start", the whole book would be one lesson
  const useToc = starts.reduce((n, places) => n + places.size, 0) > 1;

  const parts: { title?: string; texts: string[] }[] = [];
  let inChapter = false;
  files.forEach(({ html }, i) => {
    const places = useToc ? [...starts[i]].sort(([a], [b]) => a - b) : [];
    const first = htmlToText(html.slice(0, places[0]?.[0]));
    if (inChapter) parts.at(-1)!.texts.push(first);
    else parts.push({ texts: [first] });
    places.forEach(([place, titles], j) => {
      const text = htmlToText(html.slice(place, places[j + 1]?.[0]));
      parts.push({ title: titles.join(": "), texts: [text] });
      inChapter = true;
    });
  });

  const lessons: ParsedLesson[] = [];
  for (const { title, texts } of parts) {
    const textContent = texts.filter(Boolean).join("\n\n");
    if (!textContent) continue;
    lessons.push({
      title: title || titleFromText(textContent),
      textContent,
    });
  }
  return lessons;
}

export async function parseEpub(buffer: Buffer): Promise<ParsedLesson[]> {
  // epub2 requires a file path, so write buffer to a temp file
  const tempPath = join(tmpdir(), `flute-${randomUUID()}.epub`);
  writeFileSync(tempPath, buffer);

  try {
    const epub = await EPub.createAsync(tempPath);
    const read = async (id: string) => (await epub.getFileAsync(id))[0].toString("utf-8");

    const files: EpubFile[] = [];
    for (const { id, href, "media-type": type } of epub.flow as Record<string, string | undefined>[]) {
      if (!id || !href || !/html|xml/.test(type ?? "")) continue;
      try {
        const source = (await read(id)).replace(
          /<!--[\s\S]*?-->|<(script|style|head)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/gi,
          "",
        );
        files.push({ href: decodeUri(href), html: source });
      } catch {
        // Skip files that can't be read
      }
    }

    let toc: TocEntry[] = [];
    for (const { id, href, "media-type": type, properties } of Object.values(
      epub.manifest,
    ) as Record<string, string | undefined>[]) {
      if (!id || !href) continue;
      if (type !== "application/x-dtbncx+xml" && !properties?.split(" ").includes("nav")) continue;
      const entries = await read(id).then((xml) => parseToc(xml, decodeUri(href)), () => []);
      if (entries.length > toc.length) toc = entries;
    }
    return splitChapters(files, toc);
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
