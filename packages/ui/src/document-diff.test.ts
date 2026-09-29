import { describe, expect, it } from "vitest";
import { compareDocumentText } from "./document-diff.js";

describe("document comparison", () => {
  it("compares Chinese additions and removals without interpreting HTML", () => {
    const diff = compareDocumentText(
      "# 中文\n旧内容\n尾部",
      "# 中文\n<script>外部</script>\n尾部",
    );
    expect(diff.identical).toBe(false);
    expect(diff.rows.filter(({ kind }) => kind !== "equal")).toEqual([
      { kind: "removed", currentLine: 2, diskLine: null, text: "旧内容" },
      {
        kind: "added",
        currentLine: null,
        diskLine: 2,
        text: "<script>外部</script>",
      },
    ]);
  });
  it("retains empty lines and trailing newline differences", () => {
    expect(compareDocumentText("a\n", "a").rows).toContainEqual({
      kind: "removed",
      currentLine: 2,
      diskLine: null,
      text: "",
    });
    expect(compareDocumentText("", "").identical).toBe(true);
  });
  it("treats CRLF as the same display lines while preserving inputs", () => {
    const original = "a\r\n\t中文\r\n";
    const diff = compareDocumentText(original, "a\n\t中文\n");
    expect(diff.rows.every(({ kind }) => kind === "equal")).toBe(true);
    expect(original).toBe("a\r\n\t中文\r\n");
  });
  it("shows distant changes with nearby context rather than losing them behind a long prefix", () => {
    const prefix = Array.from(
      { length: 1000 },
      (_, index) => `line${index}`,
    ).join("\n");
    const diff = compareDocumentText(`${prefix}\n旧\n尾`, `${prefix}\n新\n尾`);
    expect(diff.rows).toContainEqual({
      kind: "removed",
      currentLine: 1001,
      diskLine: null,
      text: "旧",
    });
    expect(diff.rows.length).toBeLessThan(12);
  });
  it("bounds large comparisons and reports simplified output", () => {
    const diff = compareDocumentText(
      "old\n".repeat(3000),
      "new\n".repeat(3000),
    );
    expect(diff.simplified).toBe(true);
    expect(diff.truncated).toBe(true);
    expect(diff.rows.length).toBeLessThanOrEqual(601);
  });
  it("limits very long lines and excerpts large documents", () => {
    const diff = compareDocumentText("a".repeat(300_000), "b".repeat(300_000));
    expect(diff.truncated).toBe(true);
    expect(
      Math.max(...diff.rows.map(({ text }) => text.length)),
    ).toBeLessThanOrEqual(2001);
  });
});
