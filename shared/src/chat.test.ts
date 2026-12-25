import { describe, expect, it } from "bun:test";
import { DEFAULT_CHAT_SETTINGS, diffWords, readChatSettings } from "./chat";

describe("readChatSettings", () => {
  it("only takes valid settings", () => {
    expect(readChatSettings(null)).toEqual(DEFAULT_CHAT_SETTINGS);
    expect(
      readChatSettings({ practise: true, level: "d1", model: "opus", other: 1 }),
    ).toEqual({ ...DEFAULT_CHAT_SETTINGS, practise: true, model: "opus" });
  });

  it("takes a limit in percent, or none", () => {
    const base = readChatSettings({ newWords: 20 });
    const limit = (newWords: unknown) => readChatSettings({ newWords }, base).newWords;
    expect(base.newWords).toBe(20);
    expect(limit(5)).toBe(5);
    expect(limit(null)).toBeNull();
    for (const wrong of [0, 101, 7.5, "10", undefined]) expect(limit(wrong)).toBe(20);
  });

  it("keeps the settings that aren't given", () => {
    const base = readChatSettings({ corrections: "off", practise: true });
    expect(readChatSettings({ practise: false }, base)).toEqual({ ...base, practise: false });
  });
});

describe("diffWords", () => {
  const show = (before: string, after: string) =>
    diffWords(before, after)
      .map(({ text, change }) => (change === "same" ? text : `${change === "added" ? "+" : "-"}[${text}]`))
      .join("");

  it("finds changed, added and moved words", () => {
    expect(show("Ik heb gegaan naar huis.", "Ik ben naar huis gegaan.")).toBe(
      "Ik -[heb gegaan ]+[ben ]naar -[huis.]+[huis gegaan.]",
    );
    expect(show("twee brood", "twee broden kopen")).toBe("twee -[brood]+[broden kopen]");
  });

  it("gives back both texts", () => {
    const before = "Gisteren ik heb  gelopen\nnaar de markt";
    const after = "Gisteren heb ik gelopen\nnaar de markt.";
    const without = (change: string) =>
      diffWords(before, after).filter((p) => p.change !== change).map((p) => p.text).join("");
    expect(without("removed")).toBe(after);
    expect(without("added").replace(/\s+/g, " ")).toBe(before.replace(/\s+/g, " "));
    expect(diffWords("", "")).toEqual([]);
    expect(diffWords("a b", "a b")).toEqual([{ text: "a b", change: "same" }]);
  });
});
