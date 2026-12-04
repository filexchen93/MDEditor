import { describe, expect, it, vi } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { marked } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import {
  prepareClipboardCopy,
  type ClipboardCopyFormat,
} from "./clipboard-copy.js";
import {
  editPreviewCell,
  getPreviewTableClipboardTarget,
} from "./table-preview.js";

const render = (source: string) =>
  marked.parse(source, { async: false }).trim();
function selected(source: string, text: string, backward = false) {
  const from = source.indexOf(text),
    to = from + text.length;
  return createSourceEditorState({ text: source }).update({
    selection: EditorSelection.single(
      backward ? to : from,
      backward ? from : to,
    ),
  }).state;
}
const copy = (
  state: ReturnType<typeof createSourceEditorState>,
  format: ClipboardCopyFormat,
) => prepareClipboardCopy(state, format, render, (html) => html);
describe("dedicated copy snapshots", () => {
  for (const backward of [false, true])
    it(`preserves exact partial source, semantic style and immutable reverse=${backward} selection`, () => {
      const state = selected(
        "**中文ABCD** [链接](https://example.com)",
        "BC",
        backward,
      );
      const selection = state.selection;
      expect(copy(state, "markdown")).toEqual({ status: "ready", text: "BC" });
      expect(copy(state, "html")).toEqual({
        status: "ready",
        text: "<p><strong>BC</strong></p>",
      });
      expect(state.selection).toBe(selection);
      expect(state.doc.toString()).toBe(
        "**中文ABCD** [链接](https://example.com)",
      );
    });
  it("copies current source line when there is no selection", () => {
    const state = selected("first\n## 中文标题\nlast", "").update({
      selection: { anchor: 10 },
    }).state;
    expect(copy(state, "markdown")).toEqual({
      status: "ready",
      text: "## 中文标题",
    });
    expect(copy(state, "html")).toEqual({
      status: "ready",
      text: "<h2>中文标题</h2>",
    });
  });
  it("keeps CRLF in selected Markdown and does not normalize the document", () => {
    const text = "**中文**\r\nnext\r\n";
    const state = createSourceEditorState({ text, lineSeparator: "\r\n" });
    const full = state.update({
      selection: { anchor: 0, head: state.doc.length },
    }).state;
    expect(copy(full, "markdown")).toEqual({ status: "ready", text });
    expect(full.sliceDoc()).toBe(text);
  });
  it("combines independent selections and deduplicates repeated empty carets on a line", () => {
    const source = "**ABCD**\n\n*EFGH*\n";
    const state = createSourceEditorState({ text: source }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(3, 5),
          EditorSelection.range(source.indexOf("FG"), source.indexOf("FG") + 2),
        ],
        1,
      ),
    }).state;
    expect(copy(state, "markdown")).toEqual({
      status: "ready",
      text: "BC\nFG",
    });
    expect(copy(state, "html")).toEqual({
      status: "ready",
      text: "<p><strong>BC</strong></p>\n<p><em>FG</em></p>",
    });
    expect(state.selection.mainIndex).toBe(1);
    const carets = createSourceEditorState({ text: "one line" }).update({
      selection: EditorSelection.create([
        EditorSelection.cursor(1),
        EditorSelection.cursor(4),
      ]),
    }).state;
    expect(copy(carets, "markdown")).toEqual({
      status: "ready",
      text: "one line",
    });
  });
  it("copies from a read-only selection", () => {
    const state = createSourceEditorState({
      text: "**中文**",
      readOnly: true,
    }).update({ selection: { anchor: 0, head: 6 } }).state;
    expect(copy(state, "markdown")).toEqual({
      status: "ready",
      text: "**中文**",
    });
    expect(copy(state, "html")).toEqual({
      status: "ready",
      text: "<p><strong>中文</strong></p>",
    });
  });
  it("preserves selected link target and literal code", () => {
    expect(
      copy(selected('[ABCD](https://example.com "中文")', "BC"), "html"),
    ).toEqual({
      status: "ready",
      text: '<p><a href="https://example.com" title="中文">BC</a></p>',
    });
    const code = copy(
      selected("```js\n  <x> & 中文\n```", "  <x> & 中文"),
      "html",
    );
    expect(code.status).toBe("ready");
    if (code.status === "ready")
      expect(code.text).toContain("  &lt;x&gt; &amp; 中文");
  });
  it("sanitizes semantic fragments once before exposing HTML code", () => {
    const sanitize = vi.fn(() => "safe");
    const result = prepareClipboardCopy(
      selected("**ABCD**", "BC"),
      "html",
      render,
      sanitize,
    );
    expect(sanitize).toHaveBeenCalledExactlyOnceWith(
      "<p><strong>BC</strong></p>",
      "html",
    );
    expect(result).toEqual({ status: "ready", text: "safe" });
  });
  it("passes structured semantic fragments to the plain-text projector and keeps CRLF", () => {
    const source =
      "first\r\n**中文** &amp; [链接](https://example.com)\r\nlast";
    const state = createSourceEditorState({
      text: source,
      lineSeparator: "\r\n",
      readOnly: true,
    }).update({ selection: EditorSelection.single(8, 8) }).state;
    const project = vi.fn(() => "中文 & 链接\n后一行");
    expect(prepareClipboardCopy(state, "plain", render, project)).toEqual({
      status: "ready",
      text: "中文 & 链接\r\n后一行",
    });
    expect(project).toHaveBeenCalledExactlyOnceWith(
      '<p><strong>中文</strong> &amp; <a href="https://example.com">链接</a></p>',
      "plain",
    );
    expect(state.doc.lines).toBe(3);
    expect(state.selection.main.head).toBe(8);
  });
  it("does not fall back to delimiters when the plain-text selection has no visible content", () => {
    const state = selected("前文 **中文**", "**", true);
    const project = vi.fn((fragment: string) => fragment);
    expect(prepareClipboardCopy(state, "plain", render, project)).toEqual({
      status: "empty",
    });
    expect(project).toHaveBeenCalledExactlyOnceWith("", "plain");
  });
  it("reports a failed or oversized plain-text projection before replacing the clipboard", () => {
    const state = selected("前文 **中文**", "中文");
    expect(
      prepareClipboardCopy(state, "plain", render, () => {
        throw new Error("synthetic projection failure");
      }),
    ).toEqual({ status: "unavailable" });
    expect(
      prepareClipboardCopy(state, "plain", render, () =>
        "x".repeat(2 * 1024 * 1024 + 1),
      ),
    ).toEqual({ status: "tooLarge" });
  });
  it("rejects empty and oversized copies instead of replacing the clipboard with partial data", () => {
    expect(copy(createSourceEditorState({ text: "" }), "markdown")).toEqual({
      status: "empty",
    });
    const text = "a".repeat(2 * 1024 * 1024 + 1);
    const state = createSourceEditorState({ text }).update({
      selection: { anchor: 0, head: text.length },
    }).state;
    expect(copy(state, "markdown")).toEqual({ status: "tooLarge" });
  });
  it("keeps rectangular cell contents and alignment without dispatching a table edit", () => {
    const text =
      "| A | B | C |\n| --- | :---: | ---: |\n| one | **中文** | right |\n| two | next | final |";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      effects: editPreviewCell.of({
        from: 0,
        to: text.length,
        row: 2,
        column: 2,
        anchorRow: 1,
        anchorColumn: 1,
        selecting: true,
      }),
    }).state;
    const target = getPreviewTableClipboardTarget(state);
    expect(target).toEqual({
      markdown: "| **中文** | right |\n| :---: | ---: |\n| next | final |",
    });
    expect(
      prepareClipboardCopy(state, "markdown", render, (html) => html, target),
    ).toEqual({
      status: "ready",
      text: target && "markdown" in target ? target.markdown : "",
    });
    const html = prepareClipboardCopy(
      state,
      "html",
      render,
      (value) => value,
      target,
    );
    expect(html.status).toBe("ready");
    if (html.status === "ready")
      expect(html.text).toContain("<strong>中文</strong>");
    expect(state.doc.toString()).toBe(text);
  });
});
