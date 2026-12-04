import { expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { marked } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import { selectionClipboardPlainText } from "./clipboard.js";

const render = (text: string) => marked.parse(text, { async: false }).trim();
it("allows Markdown copying from a read-only hybrid selection", () => {
  const state = createSourceEditorState({
    text: "**ABCD**",
    mode: "hybrid",
    readOnly: true,
    copyMarkdownAsPlainText: true,
  }).update({ selection: EditorSelection.single(3, 5) }).state;
  expect(state.readOnly).toBe(true);
  expect(selectionClipboardPlainText(state, render)).toBe("**BC**");
  expect(state.doc.toString()).toBe("**ABCD**");
});
it.each([
  ["source", false, "BC"],
  ["source", true, "BC"],
  ["hybrid", false, "BC"],
  ["hybrid", true, "**BC**"],
] as const)(
  "%s with Markdown default %s selects the expected plain representation",
  (mode, enabled, expected) => {
    const state = createSourceEditorState({
      text: "**ABCD**",
      mode,
      copyMarkdownAsPlainText: enabled,
    }).update({ selection: EditorSelection.single(3, 5) }).state;
    expect(selectionClipboardPlainText(state, render)).toBe(expected);
    expect(state.doc.toString()).toBe("**ABCD**");
    expect(state.selection.main.from).toBe(3);
    expect(state.selection.main.to).toBe(5);
  },
);
it("keeps CRLF and reference definitions when the complete document is selected", () => {
  const text = "[中文][id]\r\n\r\n[id]: file.md\r\n";
  const initial = createSourceEditorState({
    text,
    lineSeparator: "\r\n",
    mode: "hybrid",
    copyMarkdownAsPlainText: true,
  });
  const state = initial.update({
    selection: EditorSelection.single(0, initial.doc.length),
  }).state;
  expect(selectionClipboardPlainText(state, render)).toBe(text);
});
it("uses the defined link destination instead of copying an unresolved reference fragment", () => {
  const text = '[ABCD][id]\n\n[id]: file.md "标题"';
  const state = createSourceEditorState({
    text,
    mode: "hybrid",
    copyMarkdownAsPlainText: true,
  }).update({ selection: EditorSelection.single(2, 4) }).state;
  expect(selectionClipboardPlainText(state, render)).toBe(
    '[BC](<file.md> "标题")',
  );
});
