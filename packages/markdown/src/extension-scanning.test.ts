import { describe, expect, it } from "vitest";
import { collectMarkdownExtensionRanges } from "./extensions.js";

describe("extension scanning across ordinary source gaps", () => {
  it.each(["\n", "\r\n"])(
    "keeps an unquoted gap outside an alert with %j",
    (eol) => {
      const first = ["> [!NOTE]", "> first"].join(eol);
      const source =
        first + eol + "ordinary gap" + eol + "> separate quote $x$";
      const ranges = collectMarkdownExtensionRanges(source);
      expect(
        ranges.filter((r) => r.kind === "alert").map((r) => r.source),
      ).toEqual([first]);
      expect(
        ranges
          .filter((r) => r.kind === "inline-math")
          .map((r) => ({ from: r.from, to: r.to })),
      ).toEqual([
        { from: source.indexOf("$x$"), to: source.indexOf("$x$") + 3 },
      ]);
    },
  );

  it.each(["---", "..."])(
    "retains the complete YAML header closed by %s",
    (close) => {
      const header = "---\ntitle: unchanged\n" + close;
      const source = header + "\nordinary body\n$x$";
      const ranges = collectMarkdownExtensionRanges(source);
      expect(ranges.find((r) => r.kind === "front-matter")?.source).toBe(
        header,
      );
      expect(ranges.find((r) => r.kind === "inline-math")?.source).toBe("$x$");
    },
  );

  it("keeps literal dollars inside a fence across marker-free body lines", () => {
    const source =
      "```text\n" +
      "ordinary body\n".repeat(10000) +
      "$literal$\n```\n\n$real$";
    expect(
      collectMarkdownExtensionRanges(source)
        .filter((r) => r.kind === "inline-math")
        .map((r) => r.source),
    ).toEqual(["$real$"]);
  });

  it("retains large block math boundaries and intervening plain source", () => {
    const source =
      "before\n\n$$\n" + "x + y\n".repeat(10000) + "$$\n\nafter $z$";
    const ranges = collectMarkdownExtensionRanges(source);
    expect(
      ranges.filter((r) => r.kind === "block-math").map((r) => [r.from, r.to]),
    ).toEqual([[source.indexOf("$$"), source.lastIndexOf("$$") + 2]]);
    expect(ranges.find((r) => r.kind === "inline-math")?.source).toBe("$z$");
  });

  it("keeps footnote continuation lines and later prose boundaries", () => {
    const note = "[^id]: first\n    ordinary continuation\n    $inside$";
    const source = note + "\n\nordinary body\n$outside$";
    const ranges = collectMarkdownExtensionRanges(source);
    expect(ranges.find((r) => r.kind === "footnote-definition")?.source).toBe(
      note,
    );
    expect(
      ranges.filter((r) => r.kind === "inline-math").map((r) => r.source),
    ).toEqual(["$outside$"]);
  });

  it("retains escapes and code delimiter runs before actual inline math", () => {
    const source =
      "ordinary \\$literal\\$ `code $hidden$` ``other $hidden$`` $real$";
    expect(
      collectMarkdownExtensionRanges(source)
        .filter((r) => r.kind === "inline-math")
        .map((r) => r.source),
    ).toEqual(["$real$"]);
  });
});
