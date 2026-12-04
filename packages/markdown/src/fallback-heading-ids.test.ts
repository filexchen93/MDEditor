import { Marked } from "marked";
import { describe, expect, it } from "vitest";
import { createMarkdownMarkedExtension } from "./extensions.js";

function render(source: string) {
  const parser = new Marked({ async: false });
  parser.use(createMarkdownMarkedExtension(source));
  return parser.parse(source) as string;
}

describe.each(["\n", "\r\n"])("Setext heading anchors with %j", (eol) => {
  it.each([
    ["Ordinary title", "ordinary-title", undefined],
    ["ＬＥＦＴ é 中文🙂", "left-é-中文", undefined],
    ["**Bold** [link](target.md)", "bold-link", undefined],
    ["`LEFT<br>RIGHT`", "left-br-right", undefined],
    ["LEFT\\<br>RIGHT", "left-br-right", undefined],
    ["LEFT<br>RIGHT", "left-right", "left-br-right"],
    ["LEFT <br /> RIGHT", "left-right", "left-br-right"],
    ["**LEFT<br>RIGHT**", "left-right", "left-br-right"],
    ['LEFT<BR title="hint">RIGHT', "left-right", "left-br-title-hint-right"],
    ["[**LEFT**<br>RIGHT](one.md)", "left-right", "left-br-right"],
    ["LEFT<bracket>RIGHT", "left-bracket-right", undefined],
    ["LEFT\nRIGHT", "left-right", undefined],
    ["!!!", "section", undefined],
  ] as const)(
    "preserves canonical and legacy IDs for %s",
    (text, id, legacy) => {
      const output = render(`${text.replaceAll("\n", eol)}${eol}---${eol}`);
      expect([...output.matchAll(/\bid="([^"]+)"/gu)].map((m) => m[1])).toEqual(
        [id, ...(legacy ? [legacy] : [])].map((value) => `md-heading-${value}`),
      );
      expect(output).toContain(`<h2 id="md-heading-${id}">`);
    },
  );

  it("retains complete long IDs and original Unicode heading text", () => {
    const before = "a".repeat(65535);
    const after = "a".repeat(65536);
    const text = `${before}🙂é中文${after}`;
    const id = `md-heading-${before}-é中文${after}`;
    const output = render(`${text}${eol}---${eol}`);
    expect(output).toBe(`<h2 id="${id}">${text}</h2>`);
  });
});
