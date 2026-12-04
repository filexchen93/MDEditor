import { describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { undo } from "@codemirror/commands";
import { Marked } from "marked";
import {
  createMarkdownMarkedExtension,
  defaultMarkdownProfile,
} from "@mdeditor/markdown";
import { createSourceEditorState } from "./source-editor.js";
import {
  canInsertHardBreak,
  createHardBreakTransaction,
} from "./hard-break.js";

function html(source: string) {
  const parser = new Marked({ async: false });
  parser.use(createMarkdownMarkedExtension(source, defaultMarkdownProfile));
  return parser.parse(source) as string;
}
function stateAt(text: string, from = text.indexOf("RIGHT"), to = from) {
  const state = createSourceEditorState({ text, mode: "hybrid" });
  return state.update({ selection: EditorSelection.single(from, to) }).state;
}
describe("explicit hard breaks", () => {
  it.each([
    "**LEFT RIGHT** 中文",
    '[**LEFT RIGHT**](one.md "title")',
    "> **LEFT RIGHT**",
    "> - [x] **LEFT RIGHT**",
    "3. LEFT RIGHT",
    "## LEFT RIGHT",
    "LEFT RIGHT\n---",
    "| A |\n| --- |\n| LEFT RIGHT |",
    "[^n]: LEFT RIGHT\n\nref[^n]",
  ])("preserves content, styles and block identity in %s", (text) => {
    const state = stateAt(text);
    const spec = createHardBreakTransaction(state);
    expect(spec).not.toBeNull();
    const next = state.update(spec!);
    const output = html(next.state.doc.toString());
    expect(output).toContain("<br>");
    expect(output.replace(/<[^>]*>/gu, "")).toContain("LEFT");
    expect(output).toContain("RIGHT");
    if (text.startsWith("##")) {
      expect(output).toContain('id="md-heading-left-right"');
      expect(output).toMatch(/<h2(?:\s[^>]*)?>[\s\S]*LEFT <br>RIGHT<\/h2>/u);
    }
    if (text.includes("| ---"))
      expect(output).toContain("<td>LEFT <br>RIGHT</td>");
    if (text.startsWith("[**")) {
      expect(output).toContain('href="one.md"');
      expect(output).toContain('title="title"');
    }
    let restored = next.state;
    expect(
      undo({
        state: restored,
        dispatch: (tr) => {
          restored = tr.state;
        },
      }),
    ).toBe(true);
    expect(restored.doc.toString()).toBe(text);
    expect(restored.selection.eq(state.selection)).toBe(true);
  });
  it.each(["**RIGHT** 中文", "RIGHT plain", "> RIGHT", "- RIGHT"])(
    "keeps Markdown parsed at the beginning: %s",
    (text) => {
      const state = stateAt(text);
      const spec = createHardBreakTransaction(state);
      expect(spec).not.toBeNull();
      const next = state.update(spec!).state;
      const output = html(next.doc.toString());
      expect(output).toContain("<br>");
      if (text.startsWith("**"))
        expect(output).toContain("<strong>RIGHT</strong>");
    },
  );
  it.each(["LEFT", "**LEFT**", "> LEFT", "- LEFT"])(
    "keeps an unfinished final line free of literal backslashes: %s",
    (text) => {
      const state = stateAt(text, text.length);
      const spec = createHardBreakTransaction(state);
      expect(spec).not.toBeNull();
      expect(html(state.update(spec!).state.doc.toString())).not.toContain(
        "\\",
      );
    },
  );
  it.each([
    "`LEFT RIGHT`",
    "```js\nLEFT RIGHT\n```",
    "$LEFT RIGHT$",
    "$$\nLEFT RIGHT\n$$",
    "<div>LEFT RIGHT</div>",
    "[label](LEFT-RIGHT)",
    "---\nname: RIGHT\n---",
  ])("protects literal syntax: %s", (text) => {
    const state = stateAt(text);
    expect(canInsertHardBreak(state)).toBe(false);
    expect(createHardBreakTransaction(state)).toBeNull();
  });
  it("balances a reversed cross-block selection without deleting either retained end", () => {
    const text = "**LEFT SELECT**\n\n[OTHER RIGHT](two.md)";
    const state = stateAt(text, text.indexOf("RIGHT"), text.indexOf("SELECT"));
    const spec = createHardBreakTransaction(state);
    expect(spec).not.toBeNull();
    const next = state.update(spec!).state;
    const output = html(next.doc.toString());
    expect(output).toContain("<br>");
    expect(output).toContain("LEFT");
    expect(output).toContain('href="two.md"');
    expect(output).toContain("RIGHT");
    expect(output).not.toContain("SELECT");
    expect(output).not.toContain("OTHER");
  });
});
