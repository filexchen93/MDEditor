import { describe, expect, it } from "vitest";
import {
  EditorSelection,
  EditorState,
  StateEffect,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { undo, redo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownDocumentInformationEdit,
  prepareMarkdownDocumentInformation,
} from "./document-information.js";
import { dispatchEditorTransactions } from "./selection-history.js";
import { typingStyleComposition } from "./typing-style.js";

const fixture =
  "---\ntitle: 原标题 # 保留\ncustom:\n  owner: 中文😀\n---\n\n# 正文\n\n**LEFT RIGHT**\n";
describe("document information editor transactions", () => {
  it.each(["source", "hybrid"] as const)(
    "changes only front matter in %s",
    (mode) => {
      const initial = createSourceEditorState({ text: fixture, mode });
      const state = initial.update({
        selection: EditorSelection.single(fixture.indexOf("RIGHT")),
      }).state;
      const result = createMarkdownDocumentInformationEdit(
        state,
        prepareMarkdownDocumentInformation(state),
        { title: "新标题", date: "2026-10-19" },
      );
      expect(result.error).toBeNull();
      const next = state.update(result.transaction!).state;
      expect(next.doc.toString()).toBe(
        fixture
          .replace("title: 原标题", 'title: "新标题"')
          .replace("\n---\n", '\ndate: "2026-10-19"\n---\n'),
      );
      expect(next.sliceDoc(next.selection.main.head)).toBe("RIGHT**\n");
    },
  );
  it("maps reversed multiple selections and the main index", () => {
    let state = createSourceEditorState({ text: fixture });
    const at = fixture.indexOf("LEFT");
    state = state.update({
      effects: StateEffect.appendConfig.of(
        EditorState.allowMultipleSelections.of(true),
      ),
      selection: EditorSelection.create(
        [
          EditorSelection.range(at + 4, at),
          EditorSelection.cursor(fixture.length),
        ],
        1,
      ),
    }).state;
    const result = createMarkdownDocumentInformationEdit(
      state,
      prepareMarkdownDocumentInformation(state),
      { title: "新标题" },
    );
    const next = state.update(result.transaction!).state;
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(2);
    const first = next.selection.ranges[0]!;
    expect(first.anchor).toBeGreaterThan(first.head);
    expect(next.sliceDoc(first.from, first.to)).toBe("LEFT");
    expect(next.selection.main.head).toBe(next.doc.length);
  });
  it("preserves CRLF output and its final-newline state", () => {
    const source = "中文😀\r\n\r\n**正文**";
    const state = createSourceEditorState({
      text: source,
      lineSeparator: "\r\n",
    });
    const result = createMarkdownDocumentInformationEdit(
      state,
      prepareMarkdownDocumentInformation(state),
      { title: "新标题", cover: true },
    );
    const next = state.update(result.transaction!).state;
    expect(next.sliceDoc()).toBe(
      '---\r\ntitle: "新标题"\r\nmdeditor-cover: true\r\n---\r\n\r\n' + source,
    );
  });
  it("does not create a transaction for unchanged apply", () => {
    const state = createSourceEditorState({ text: fixture });
    expect(
      createMarkdownDocumentInformationEdit(
        state,
        prepareMarkdownDocumentInformation(state),
        { title: "原标题" },
      ),
    ).toEqual({ transaction: null, error: null });
  });
  it("rejects a stale snapshot after another edit", () => {
    const state = createSourceEditorState({ text: fixture });
    const target = prepareMarkdownDocumentInformation(state);
    const next = state.update({
      changes: { from: state.doc.length, insert: "续写" },
    }).state;
    const result = createMarkdownDocumentInformationEdit(next, target, {
      title: "新",
    });
    expect(result.transaction).toBeNull();
    expect(result.error).toContain("已变化");
  });
  it("allows selection-only changes while the dialog is open", () => {
    const state = createSourceEditorState({ text: fixture });
    const target = prepareMarkdownDocumentInformation(state);
    const next = state.update({
      selection: EditorSelection.cursor(state.doc.length),
    }).state;
    expect(
      createMarkdownDocumentInformationEdit(next, target, { title: "新" })
        .error,
    ).toBeNull();
  });
  it("guards read-only state", () => {
    const state = createSourceEditorState({ text: fixture, readOnly: true });
    const result = createMarkdownDocumentInformationEdit(
      state,
      prepareMarkdownDocumentInformation(state),
      { title: "新" },
    );
    expect(result.transaction).toBeNull();
    expect(result.error).toContain("只读");
  });
  it("guards composition", () => {
    const state = createSourceEditorState({ text: fixture }).update({
      effects: typingStyleComposition.of(true),
    }).state;
    const result = createMarkdownDocumentInformationEdit(
      state,
      prepareMarkdownDocumentInformation(state),
      { title: "新" },
    );
    expect(result.transaction).toBeNull();
    expect(result.error).toContain("完成当前输入");
  });
  it("honors the document profile", () => {
    const state = createSourceEditorState({
      text: fixture,
      markdownProfile: createMarkdownProfile({ frontMatter: false }),
    });
    const target = prepareMarkdownDocumentInformation(state);
    expect(target.source.status).toBe("disabled");
    expect(
      createMarkdownDocumentInformationEdit(state, target, { title: "新" })
        .transaction,
    ).toBeNull();
  });
  it("restores exact source and selection with independent undo/redo", () => {
    let state = createSourceEditorState({ text: fixture }).update({
      selection: EditorSelection.single(
        fixture.indexOf("RIGHT"),
        fixture.indexOf("LEFT"),
      ),
    }).state;
    const original = state;
    const view = {
      get state() {
        return state;
      },
      update(transactions: readonly Transaction[]) {
        state = transactions.at(-1)!.state;
      },
      dispatch(spec: TransactionSpec) {
        dispatchEditorTransactions([state.update(spec)], view);
      },
    } as unknown as EditorView;
    const edited = createMarkdownDocumentInformationEdit(
      state,
      prepareMarkdownDocumentInformation(state),
      { title: "新标题", cover: true },
    );
    view.dispatch(edited.transaction!);
    const changed = state;
    view.dispatch({
      changes: { from: state.doc.length, insert: "续写😀" },
      userEvent: "input.type",
    });
    const historyTarget = () => ({
      state,
      dispatch: (transaction: Transaction) =>
        dispatchEditorTransactions([transaction], view),
    });
    expect(undo(historyTarget())).toBe(true);
    expect(state.doc.eq(changed.doc)).toBe(true);
    expect(undo(historyTarget())).toBe(true);
    expect(state.sliceDoc()).toBe(original.sliceDoc());
    expect(state.selection.eq(original.selection)).toBe(true);
    expect(redo(historyTarget())).toBe(true);
    expect(state.sliceDoc()).toBe(changed.sliceDoc());
    expect(state.selection.eq(changed.selection)).toBe(true);
  });
});
