import { ensureSyntaxTree } from "@codemirror/language";
import { indentLess, insertTab, redo, undo } from "@codemirror/commands";
import { EditorSelection, type EditorState } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import {
  collectDocumentOutline,
  createSourceEditorState,
  getTableCellTarget,
} from "./source-editor.js";

describe("source editor state", () => {
  it.each([
    { text: "", lineSeparator: "\n", hasFinalNewline: false },
    { text: "中文🙂", lineSeparator: "\n", hasFinalNewline: false },
    { text: "中文\n", lineSeparator: "\n", hasFinalNewline: true },
    { text: "中文\r", lineSeparator: "\n", hasFinalNewline: true },
    { text: "中文\r\n", lineSeparator: "\r\n", hasFinalNewline: true },
  ] as const)(
    "notifies document metadata using only a bounded tail for $text",
    ({ text, lineSeparator, hasFinalNewline }) => {
      const onDocumentChange = vi.fn();
      const state = createSourceEditorState({
        text: "before",
        lineSeparator,
        onDocumentChange,
      });
      const transaction = state.update({
        changes: { from: 0, to: state.doc.length, insert: text },
      });
      const next = transaction.state;
      const slice = vi.spyOn(next, "sliceDoc");
      for (const listener of next.facet(EditorView.updateListener)) {
        listener({
          state: next,
          docChanged: transaction.docChanged,
        } as ViewUpdate);
      }
      expect(onDocumentChange).toHaveBeenCalledExactlyOnceWith({
        length: next.doc.length,
        hasFinalNewline,
      });
      expect(slice.mock.calls).toEqual([
        [Math.max(0, next.doc.length - 1), next.doc.length],
      ]);
    },
  );

  it("keeps opt-in text snapshots compatible through edits, undo and redo, ignoring selection", () => {
    const onDocumentChange = vi.fn();
    const onTextChange = vi.fn();
    let state = createSourceEditorState({
      text: "中文\r\n",
      lineSeparator: "\r\n",
      onDocumentChange,
      onTextChange,
    });
    const dispatch = (transaction: ReturnType<EditorState["update"]>) => {
      state = transaction.state;
      for (const listener of state.facet(EditorView.updateListener)) {
        listener({ state, docChanged: transaction.docChanged } as ViewUpdate);
      }
    };
    dispatch(state.update({ selection: { anchor: 1 } }));
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(onTextChange).not.toHaveBeenCalled();
    dispatch(
      state.update({ changes: { from: state.doc.length, insert: "末尾" } }),
    );
    expect(undo({ state, dispatch })).toBe(true);
    expect(redo({ state, dispatch })).toBe(true);
    expect(onTextChange.mock.calls).toEqual([
      ["中文\r\n末尾"],
      ["中文\r\n"],
      ["中文\r\n末尾"],
    ]);
    expect(onDocumentChange.mock.calls).toEqual([
      [{ length: 5, hasFinalNewline: false }],
      [{ length: 3, hasFinalNewline: true }],
      [{ length: 5, hasFinalNewline: false }],
    ]);
  });

  it("inserts literal tabs and indents selected CRLF lines reversibly", () => {
    let state = createSourceEditorState({
      text: "中文\r\nsecond\r\n",
      lineSeparator: "\r\n",
    });
    const dispatch = (transaction: ReturnType<EditorState["update"]>) => {
      state = transaction.state;
    };
    state = state.update({ selection: EditorSelection.cursor(2) }).state;
    expect(insertTab({ state, dispatch })).toBe(true);
    expect(state.sliceDoc()).toBe("中文\t\r\nsecond\r\n");
    expect(undo({ state, dispatch })).toBe(true);
    expect(state.sliceDoc()).toBe("中文\r\nsecond\r\n");
    state = state.update({
      selection: { anchor: 0, head: state.doc.line(3).from },
    }).state;
    expect(insertTab({ state, dispatch })).toBe(true);
    expect(state.sliceDoc()).toBe("\t中文\r\n\tsecond\r\n");
    expect(indentLess({ state, dispatch })).toBe(true);
    expect(state.sliceDoc()).toBe("中文\r\nsecond\r\n");
    state = createSourceEditorState({ text: "甲乙\n丙丁" });
    state = state.update({
      selection: EditorSelection.create([
        EditorSelection.cursor(1),
        EditorSelection.cursor(4),
      ]),
    }).state;
    expect(insertTab({ state, dispatch })).toBe(true);
    expect(state.sliceDoc()).toBe("甲\t乙\n丙\t丁");
  });

  it("round-trips CRLF through CodeMirror when configured", () => {
    const text = "first\r\nsecond\r\n";
    const state = createSourceEditorState({ text, lineSeparator: "\r\n" });

    expect(state.doc.toString()).toBe("first\nsecond\n");
    expect(state.sliceDoc()).toBe(text);
    expect(state.lineBreak).toBe("\r\n");
  });

  it("exposes a read-only state for unsupported documents", () => {
    const state = createSourceEditorState({ text: "visible", readOnly: true });

    expect(state.readOnly).toBe(true);
    expect(state.doc.toString()).toBe("visible");
  });

  it("mounts a language parser for named fenced code", () => {
    const text = "```js\nconst answer = 42\n```";
    const state = createSourceEditorState({ text });
    const variablePosition = text.indexOf("answer") + 1;

    const tree = ensureSyntaxTree(state, state.doc.length, 1000);

    expect(tree?.resolveInner(variablePosition, 1).name).toBe(
      "VariableDefinition",
    );
  });

  it("parses the declared GFM dialect without enabling optional syntax", () => {
    const text = [
      "- [ ] task",
      "",
      "| A | B |",
      "| --- | --- |",
      "| one | two |",
      "",
      "~~done~~ www.example.com ^not-superscript^",
    ].join("\n");
    const state = createSourceEditorState({ text });
    const tree = ensureSyntaxTree(state, state.doc.length, 1000);
    const names: string[] = [];
    tree?.iterate({
      enter: ({ name }) => {
        names.push(name);
      },
    });

    expect(names).toEqual(
      expect.arrayContaining([
        "Task",
        "TaskMarker",
        "Table",
        "TableCell",
        "Strikethrough",
        "URL",
      ]),
    );
    expect(names).not.toContain("Superscript");
  });

  it("navigates every table cell and appends a row after the last cell", () => {
    const text = ["| A\\|A | B |", "| --- | --- |", "| one |  |"].join("\n");
    const state = createSourceEditorState({ text });
    const bodyLine = state.doc.line(3);

    const emptyCell = getTableCellTarget(state, text.indexOf("one") + 1, 1);
    expect(emptyCell).toEqual({ anchor: bodyLine.to - 2 });

    const appended = getTableCellTarget(state, bodyLine.to - 2, 1);
    expect(appended).toEqual({
      anchor: text.length + 3,
      append: { from: text.length, insert: "\n|  |  |" },
    });

    const previous = getTableCellTarget(state, bodyLine.to - 2, -1);
    expect(previous).toEqual({ anchor: bodyLine.from + 2 });
  });

  it("keeps CodeMirror offsets correct when table cells contain emoji", () => {
    const text = ["| 🙂 | B |", "| --- | --- |", "| C | D |"].join("\n");
    const state = createSourceEditorState({ text });
    const target = getTableCellTarget(state, text.indexOf("🙂") + 1, 1);

    expect(target).toEqual({ anchor: text.indexOf("B") });
  });

  it("keeps indentation and trailing whitespace outside table cells and appends the correct column count", () => {
    const text = ["  | A | B |", "  | --- | --- |", "  | C | D | "].join("\n");
    const state = createSourceEditorState({ text });
    expect(getTableCellTarget(state, text.indexOf("A"), -1)).toBeNull();
    expect(getTableCellTarget(state, text.indexOf("A"), 1)).toEqual({
      anchor: text.indexOf("B"),
    });
    expect(getTableCellTarget(state, text.indexOf("D"), -1)).toEqual({
      anchor: text.indexOf("C"),
    });
    expect(
      getTableCellTarget(state, text.indexOf("D"), 1)?.append?.insert,
    ).toBe("\n|  |  |");
  });

  it("derives heading levels and edit positions without reading fenced code", () => {
    const text = [
      "# Top **bold** #",
      "",
      "Setext title",
      "============",
      "",
      "```md",
      "# hidden",
      "```",
      "",
      "###",
      "",
      "  ## Nested",
    ].join("\n");
    const state = createSourceEditorState({ text });
    const tree = ensureSyntaxTree(state, state.doc.length, 1000);

    expect(tree).not.toBeNull();
    expect(collectDocumentOutline(state, tree ?? undefined)).toEqual([
      { level: 1, text: "Top **bold**", from: text.indexOf("Top") },
      {
        level: 1,
        text: "Setext title",
        from: text.indexOf("Setext title"),
      },
      {
        level: 3,
        text: "无标题",
        from: text.indexOf("###") + 3,
        anchorText: "",
      },
      { level: 2, text: "Nested", from: text.indexOf("Nested") },
    ]);
  });

  it("finds headings inside lists and quotes while ignoring code, tables and HTML", () => {
    const text = [
      "> ## Quoted *title*",
      ">",
      "> - ### Listed 🙂",
      "",
      "- Nested setext",
      "  -------------",
      "",
      "```javascript",
      "// # Code comment",
      "const template = `## Template`;",
      "```",
      "",
      "    # Indented code",
      "",
      "| # Table | ## Cell |",
      "| --- | --- |",
      "| ### Hidden | Text |",
      "",
      "<div>",
      "# HTML body",
      "</div>",
      "",
      "# Final",
    ].join("\n");
    const state = createSourceEditorState({ text });
    const tree = ensureSyntaxTree(state, state.doc.length, 1000);

    expect(tree).not.toBeNull();
    expect(collectDocumentOutline(state, tree ?? undefined)).toEqual([
      { level: 2, text: "Quoted *title*", from: text.indexOf("Quoted") },
      { level: 3, text: "Listed 🙂", from: text.indexOf("Listed") },
      { level: 2, text: "Nested setext", from: text.indexOf("Nested") },
      { level: 1, text: "Final", from: text.indexOf("Final") },
    ]);
  });
});
