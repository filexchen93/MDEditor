import { describe, expect, it } from "vitest";
import {
  htmlTextChunks,
  maximumUnchunkedHtmlText,
} from "./html-text-chunks.js";

describe("derived HTML text boundaries", () => {
  it.each([0, 1, 65536, maximumUnchunkedHtmlText])(
    "keeps %i-character nodes unchanged",
    (length) => expect(htmlTextChunks("a".repeat(length))).toBeNull(),
  );

  it.each([maximumUnchunkedHtmlText + 1, 10 * maximumUnchunkedHtmlText])(
    "preserves all %i characters and UTF-8 bytes without adding breaks",
    (length) => {
      const input = '中文🙂<>&"\n' + "a".repeat(length);
      const chunks = htmlTextChunks(input)!;
      expect(chunks.length).toBeGreaterThan(1);
      expect(
        Math.max(...chunks.map((chunk) => chunk.length)),
      ).toBeLessThanOrEqual(65536);
      expect(chunks.join("")).toBe(input);
      expect(
        Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).equals(
          Buffer.from(input),
        ),
      ).toBe(true);
    },
  );

  it.each([65534, 65535, 65536, 131070, 131071])(
    "keeps surrogate pairs and combining text at offset %i intact",
    (offset) => {
      const input =
        "a".repeat(offset) +
        "🙂e\u0301中👩‍💻" +
        "b".repeat(maximumUnchunkedHtmlText);
      const chunks = htmlTextChunks(input)!;
      expect(chunks.join("")).toBe(input);
      expect(
        Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).equals(
          Buffer.from(input),
        ),
      ).toBe(true);
    },
  );

  it("does not expose CRLF to separate HTML newline normalization", () => {
    const input =
      "a".repeat(65535) + "\r\n" + "b".repeat(maximumUnchunkedHtmlText);
    const chunks = htmlTextChunks(input)!;
    expect(chunks.join("")).toBe(input);
    expect(chunks.some((chunk) => chunk.endsWith("\r"))).toBe(false);
  });
});
