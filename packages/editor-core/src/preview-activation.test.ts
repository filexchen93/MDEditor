import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { previewTextIndex } from "./preview-activation.js";

function index(
  source: string,
  from = 0,
  to = source.length,
  atomicEscapes = false,
) {
  return previewTextIndex(
    createSourceEditorState({ text: source }),
    from,
    to,
    (entity) => ({ "&amp;": "&", "&#x1f642;": "🙂" })[entity] ?? entity,
    atomicEscapes,
  );
}

describe("preview character positions", () => {
  it("excludes Markdown markers and link destinations while retaining each repeated text position", () => {
    const source = "**repeat** [repeat](repeat) repeat";
    const mapped = index(source);
    expect(mapped.text).toBe("repeat repeat repeat");
    expect(mapped.positions[0]).toBe(2);
    expect(mapped.positions[7]).toBe(source.indexOf("[repeat]") + 1);
    expect(mapped.positions[14]).toBe(source.lastIndexOf("repeat"));
    expect(mapped.ends[5]).toBe(8);
  });

  it("maps escaped punctuation, HTML entities, emoji and a clipped document range", () => {
    const source = "前言\n\n**中文** \\* &amp; &#x1f642;";
    const mapped = index(source, 4);
    expect(mapped.text).toBe("中文 * & 🙂");
    expect(mapped.positions[3]).toBe(source.indexOf("\\*") + 1);
    expect(mapped.positions[5]).toBe(source.indexOf("&amp;"));
    expect(mapped.ends[5]).toBe(source.indexOf("&amp;") + 5);
    expect(mapped.positions.slice(-3, -1)).toEqual([
      source.indexOf("&#x1f642;"),
      source.indexOf("&#x1f642;"),
    ]);
    expect(mapped.ends.at(-1)).toBe(source.length);
  });

  it("ignores HTML tags, comments and attributes even when their text repeats in the content", () => {
    const source =
      '<div title="repeat > repeat">repeat <b>中文</b><!-- hidden --></div>';
    const mapped = index(source);
    expect(mapped.text).toBe("repeat 中文");
    expect(mapped.positions[0]).toBe(source.indexOf(">repeat") + 1);
  });

  it("keeps literal HTML, entities and backslashes inside code", () => {
    const source = "`<b> &amp; \\*`";
    expect(index(source).text).toBe("<b> &amp; \\*");
  });

  it("retains visible bare URLs", () => {
    const source = "https://visible.invalid/path";
    const mapped = index(source);
    expect(mapped.text).toBe(source);
    expect(mapped.positions[0]).toBe(0);
    expect(mapped.ends.at(-1)).toBe(source.length);
  });

  it("retains angle autolink text without treating it as an HTML tag", () => {
    const url = "https://visible.invalid/path";
    const source = `<${url}>`;
    const mapped = index(source);
    expect(mapped.text).toBe(url);
    expect(mapped.positions[0]).toBe(1);
    expect(mapped.ends.at(-1)).toBe(source.length - 1);
  });

  it("retains the label of an email autolink", () => {
    const label = "writer@example.invalid";
    const source = `<${label}>`;
    const mapped = index(source);
    expect(mapped.text).toBe(label);
    expect(mapped.positions[0]).toBe(1);
    expect(mapped.ends.at(-1)).toBe(source.length - 1);
  });

  it("retains literal backslashes inside autolinks in both mapping modes", () => {
    const label = "https://example.invalid/a\\*b";
    const source = `<${label}>`;
    for (const atomic of [false, true]) {
      const mapped = index(source, 0, source.length, atomic);
      expect(mapped.text).toBe(label);
      expect(mapped.positions[label.indexOf("\\")]).toBe(source.indexOf("\\"));
      expect(mapped.positions[label.lastIndexOf("b")]).toBe(
        source.lastIndexOf("b"),
      );
    }
  });

  it("still decodes displayed entities inside autolinks", () => {
    const source = "<https://example.invalid/x?a=&amp;b=1>";
    const mapped = index(source, 0, source.length, true);
    expect(mapped.text).toBe("https://example.invalid/x?a=&b=1");
    const visible = mapped.text.indexOf("&");
    expect(mapped.positions[visible]).toBe(source.indexOf("&amp;"));
    expect(mapped.ends[visible]).toBe(source.indexOf("&amp;") + 5);
  });

  it("still omits explicit link and image destinations alongside visible autolinks", () => {
    const source =
      "[link](https://hidden.invalid) ![alt](hidden.png) <https://shown.invalid>";
    const mapped = index(source);
    expect(mapped.text).toBe("link alt https://shown.invalid");
    expect(mapped.positions[mapped.text.indexOf("https://shown")]).toBe(
      source.indexOf("https://shown"),
    );
  });

  it("optionally maps escaped punctuation as a whole source atom", () => {
    const source = "甲 \\| 乙 \\* 丙";
    const mapped = index(source, 0, source.length, true);
    expect(mapped.text).toBe("甲 | 乙 * 丙");
    for (const symbol of ["|", "*"]) {
      const visible = mapped.text.indexOf(symbol);
      const raw = source.indexOf("\\" + symbol);
      expect(mapped.positions[visible]).toBe(raw);
      expect(mapped.ends[visible]).toBe(raw + 2);
      expect(index(source).positions[visible]).toBe(raw + 1);
    }
  });

  it("keeps backslashes literal inside inline code in atomic mode", () => {
    const source = "\\| `\\|`";
    const mapped = index(source, 0, source.length, true);
    expect(mapped.text).toBe("| \\|");
    expect(mapped.positions[0]).toBe(0);
    expect(mapped.positions[2]).toBe(source.indexOf("\\|", 2));
  });

  it("keeps absolute positions for escaped punctuation and entities in a clipped table cell", () => {
    const source = "Before\n\n| H |\n| --- |\n| \\| &amp; |\n\nAfter";
    const from = source.indexOf("\\|");
    const to = from + "\\| &amp;".length;
    const mapped = index(source, from, to, true);
    expect(mapped.text).toBe("| &");
    expect(mapped.positions[0]).toBe(from);
    expect(mapped.ends[0]).toBe(from + 2);
    expect(mapped.positions[2]).toBe(source.indexOf("&amp;"));
    expect(mapped.ends[2]).toBe(source.indexOf("&amp;") + 5);
    expect(mapped.positions.at(-1)).toBe(to);
  });
});
