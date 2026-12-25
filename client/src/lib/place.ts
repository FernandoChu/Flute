import { tokenize } from "shared";
import { hasRoom } from "../components/SidePanel";

/** The height of what covers the top of the page */
export const TOP_BAR_PX = 58;

/** Where a selected text is, given where it was. Null if it's gone. */
export function findPlace(text: string, selection: string, position: number): number | null {
  // Not all of it: the spaces in a phrase can be different
  if (text.startsWith(selection.split(/\s/)[0], position)) return position;
  let nearest: number | null = null;
  for (let at = text.indexOf(selection); at !== -1; at = text.indexOf(selection, at + 1))
    if (nearest === null || Math.abs(at - position) < Math.abs(nearest - position)) nearest = at;
  return nearest;
}

/** Where a token starts, in characters */
export const startOfToken = (text: string, index: number): number =>
  tokenize(text)
    .slice(0, index)
    .reduce((at, token) => at + token.text.length, 0);

/** Light up a part of a `TokenizedText`, and scroll there if it isn't in view */
export function showPlace(
  container: HTMLElement | null,
  text: string,
  tokenOffset: number,
  { position, length }: { position: number; length: number },
): void {
  let at = 0;
  const found = tokenize(text).flatMap((token, i) => {
    const start = at;
    at += token.text.length;
    if (start >= position + length || at <= position) return [];
    return container?.querySelector<HTMLElement>(`[data-token-idx="${tokenOffset + i}"]`) ?? [];
  });
  if (found.length === 0) return;
  // In the middle of what the panel leaves free
  const { top } = found[0].getBoundingClientRect();
  const panel = document.querySelector("[role=dialog]")?.getBoundingClientRect();
  const bottom =
    hasRoom() || !panel
      ? window.innerHeight
      : // It grows up to `52dvh` once there's an answer
        Math.min(panel.top, window.innerHeight * 0.48);
  if (top < TOP_BAR_PX + 20 || top > bottom - 60)
    window.scrollBy({ top: top - (TOP_BAR_PX + bottom) / 2, behavior: "instant" });
  for (const element of found) element.classList.add("place-found");
  setTimeout(() => found.forEach((element) => element.classList.remove("place-found")), 2000);
}
