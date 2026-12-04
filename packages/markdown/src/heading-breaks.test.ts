import { describe, expect, it } from "vitest";
import { Marked } from "marked";
import {
  createMarkdownMarkedExtension,
  createMarkdownHeadingSlug,
  normalizeMarkdownHeadingBreaks,
} from "./extensions.js";
function render(source: string) {
  const parser = new Marked({ async: false });
  parser.use(createMarkdownMarkedExtension(source));
  return parser.parse(source) as string;
}
describe("visible heading line breaks", () => {
  it.each([
    ["LEFT<br>RIGHT", "LEFT RIGHT"],
    ["LEFT <br> <br /> RIGHT", "LEFT RIGHT"],
    ["**LEFT<BR />RIGHT**", "**LEFT RIGHT**"],
    ['[LEFT<br title="hint">RIGHT](one.md)', "[LEFT RIGHT](one.md)"],
    ["`LEFT<br>RIGHT`", "`LEFT<br>RIGHT`"],
    ["LEFT\\<br>RIGHT", "LEFT\\<br>RIGHT"],
    ['<span title="<br>">LEFT</span>', '<span title="<br>">LEFT</span>'],
  ])("normalizes only actual break tags in %s", (source, expected) =>
    expect(normalizeMarkdownHeadingBreaks(source)).toBe(expected),
  );
  it("keeps ordinary heading IDs and a unique legacy break alias", () => {
    const output = render("[toc]\n\n## LEFT<br>RIGHT");
    expect(output).toContain('id="md-heading-left-right"');
    expect(output).toContain('<span id="md-heading-left-br-right"></span>');
    expect(output).toContain('href="#md-heading-left-right">LEFT RIGHT</a>');
  });
  it("prioritizes canonical IDs over conflicting aliases and retains literal code", () => {
    const output = render("## LEFT<br>RIGHT\n\n## `LEFT<br>RIGHT`");
    const ids = [...output.matchAll(/\bid="([^"]+)"/gu)].map(
      (match) => match[1],
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(output).toContain('id="md-heading-left-br-right"');
    expect(output).toContain("<code>LEFT&lt;br&gt;RIGHT</code>");
    expect(createMarkdownHeadingSlug("`LEFT<br>RIGHT`")).toBe("left-br-right");
  });
});
