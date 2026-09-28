import { describe, expect, it } from "vitest";
import {
  MAX_CUSTOM_WORDS,
  normalizeCustomWord,
  parseCustomWords,
} from "./custom-dictionary.js";

describe("personal dictionary boundaries", () => {
  it("normalizes capitalization and apostrophes without accepting paths or markup", () => {
    expect(normalizeCustomWord(" Quuxword ")).toBe("quuxword");
    expect(normalizeCustomWord("Writer’s")).toBe("writer's");
    for (const value of [
      "../private",
      "<script>",
      "中文",
      "a".repeat(65),
      "two words",
    ])
      expect(normalizeCustomWord(value)).toBeNull();
  });
  it("deduplicates, filters corrupt storage and bounds imported words", () => {
    expect(
      parseCustomWords(["Quuxword", "quuxword", null, "abc/path", "writer's"]),
    ).toEqual(["quuxword", "writer's"]);
    expect(parseCustomWords({})).toEqual([]);
    const words = Array.from(
      { length: 600 },
      (_, index) =>
        `word${String.fromCharCode(97 + Math.floor(index / 26))}${String.fromCharCode(97 + (index % 26))}`,
    );
    expect(parseCustomWords(words)).toHaveLength(MAX_CUSTOM_WORDS);
  });
});
