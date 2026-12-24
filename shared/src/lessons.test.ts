import { describe, expect, it } from "bun:test";
import { countStatuses, previewText } from "./lessons";

describe("countStatuses", () => {
  it("counts each word once, and unknown words as new", () => {
    const statuses = new Map([["hond", 5]]);
    const counts = countStatuses("De hond. De HOND! constructor", (t) => statuses.get(t));
    expect(counts).toEqual({ 0: 2, 1: 0, 2: 0, 3: 0, 4: 0, 5: 1, 6: 0 });
  });
});

describe("previewText", () => {
  it("is on one line, and short", () => {
    expect(previewText(" a\n\n b ")).toBe("a b");
    expect(previewText("woord ".repeat(100))).toMatch(/^.{170,180}…$/);
  });
});
