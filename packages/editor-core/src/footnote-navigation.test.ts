import { describe, expect, it } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  StateEffect,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { undo, redo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { keymap } from "@codemirror/view";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownFootnoteNavigation,
  footnoteNavigationState,
} from "./footnote-navigation.js";
import { readMarkdownFootnotes } from "./footnote-editing.js";
import { editPreviewCell, previewCellState } from "./table-preview.js";

function state(text: string, at = 0, readOnly = false) {
  const initial = createSourceEditorState({ text, readOnly }).update({
    selection: EditorSelection.single(at),
  }).state;
  expect(ensureSyntaxTree(initial, initial.doc.length, 1000)).not.toBeNull();
  return initial;
}
function jump(
  current: EditorState,
  at = current.selection.main.head,
  cell = false,
) {
  const target = createMarkdownFootnoteNavigation(current, at, cell);
  expect(target).not.toBeNull();
  const transaction = current.update(target!.transaction);
  expect(transaction.docChanged).toBe(false);
  expect(transaction.annotation(Transaction.addToHistory)).toBe(false);
  return transaction.state;
}

describe("source-backed footnote navigation", () => {
  it("separates rapid typing before and after a jump even when the original edit contains the destination", () => {
    const source = "正文[^a]\n\n[^a]: 说明";
    let current = state("").update({
      changes: { from: 0, insert: source },
      selection: { anchor: source.length },
      userEvent: "input.type",
      // Use epoch milliseconds: zero is CodeMirror's isolated-history sentinel.
      annotations: Transaction.time.of(1_700_000_000_000),
    }).state;
    expect(ensureSyntaxTree(current, current.doc.length, 1000)).not.toBeNull();
    current = jump(current);
    const at = current.selection.main.head;
    current = current.update({
      changes: { from: at, insert: "续" },
      selection: { anchor: at + 1 },
      userEvent: "input.type",
      annotations: Transaction.time.of(1_700_000_000_001),
    }).state;
    const view = {
      get state() {
        return current;
      },
      dispatch(spec: TransactionSpec) {
        current = current.update(spec).state;
      },
    } as unknown as EditorView;
    expect(undo(view)).toBe(true);
    expect(current.doc.toString()).toBe(source);
    expect(undo(view)).toBe(true);
    expect(current.doc.toString()).toBe("");
    expect(redo(view)).toBe(true);
    expect(current.doc.toString()).toBe(source);
    expect(redo(view)).toBe(true);
    expect(current.doc.toString()).toBe(
      source.replace("正文[^a]", "正文[^a]续"),
    );
  });
  it("gives the actual Mod-Enter navigation binding priority over default blank-line insertion", () => {
    const source = "正文[^a]\n\n[^a]: 说明";
    let current = state(source, 4);
    const view = {
      get state() {
        return current;
      },
      composing: false,
      dispatch(spec: TransactionSpec) {
        current = current.update(spec).state;
      },
      focus() {},
    } as unknown as EditorView;
    const binding = current
      .facet(keymap)
      .flat()
      .find((binding) => binding.key === "Mod-Enter");
    expect(binding?.run?.(view)).toBe(true);
    expect(current.doc.toString()).toBe(source);
    expect(current.selection.main.head).toBe(source.indexOf("说明"));
    expect(binding?.run?.(view)).toBe(true);
    expect(current.selection.main.head).toBe("正文[^a]".length);
  });
  it("jumps to definition prose and returns after the exact shared reference", () => {
    const source = "首次[^来源]，再次[^来源]。\n\n[^来源]: 注释内容";
    let current = state(source, source.indexOf("再次") + 3);
    current = jump(current);
    expect(current.selection.main.head).toBe(source.indexOf("注释内容"));
    expect(current.field(footnoteNavigationState).size).toBe(1);
    current = jump(current);
    expect(current.selection.main.head).toBe(source.indexOf("。"));
    expect(current.doc.toString()).toBe(source);
  });

  it("uses the first valid reference when a definition was opened directly", () => {
    const source = "第一次[^A] 再次[^a]\n\n[^a]: 说明";
    expect(
      jump(state(source, source.indexOf("说明"))).selection.main.head,
    ).toBe(source.indexOf(" 再次"));
  });

  it.each(["[^ID]: 首个\n\n[^id]: 重复", "[^id]: 首个\n\n    第二段"])(
    "uses the first case-insensitive definition: %s",
    (definition) => {
      const source = "正文[^Id]\n\n" + definition;
      expect(jump(state(source, 4)).selection.main.head).toBe(
        source.indexOf("首个"),
      );
    },
  );

  it.each(["> - ", "- > ", "> ", "- "])(
    "retains nested source positions for %s",
    (prefix) => {
      const source = `${prefix}正文[^来源]\n\n${prefix}[^来源]: **多段**\n\n后文`;
      let current = state(source, source.indexOf("[^来源]") + 2);
      current = jump(current);
      expect(current.selection.main.head).toBe(source.indexOf("**多段**"));
      current = jump(current);
      expect(current.selection.main.head).toBe(
        source.indexOf("[^来源]") + "[^来源]".length,
      );
    },
  );

  it("maps remembered references when definition edits shift the document", () => {
    const source = "[^a]: 前置定义\n\n第一次[^a]，第二次[^a]。";
    let current = jump(state(source, source.lastIndexOf("[^a]") + 2));
    const at = current.selection.main.head;
    current = current.update({
      changes: { from: at, insert: "新内容" },
      selection: { anchor: at + 3 },
      userEvent: "input.type",
    }).state;
    current = jump(current);
    expect(current.selection.main.head).toBe(
      current.doc.toString().indexOf("。"),
    );
  });

  it("falls back safely after the remembered reference is deleted", () => {
    const source = "第一[^a]，第二[^a]。\n\n[^a]: 说明";
    let current = jump(state(source, source.lastIndexOf("[^a]。") + 2));
    const from = source.indexOf("第二");
    current = current.update({
      changes: { from, to: from + "第二[^a]".length },
      userEvent: "input.delete",
    }).state;
    expect(jump(current).selection.main.head).toBe("第一[^a]".length);
  });

  it("does not carry origins between editor documents", () => {
    const source = "第一[^a] 第二[^a]\n\n[^a]: 说明";
    const first = jump(state(source, source.indexOf("第二") + 3));
    expect(first.field(footnoteNavigationState).size).toBe(1);
    const other = state(source, source.indexOf("说明"));
    expect(other.field(footnoteNavigationState).size).toBe(0);
    expect(jump(other).selection.main.head).toBe("第一[^a]".length);
  });

  it("reuses the same index for selection-only navigation but refreshes after source changes", () => {
    const source = "正文[^a]\n\n[^a]: 说明";
    const initial = state(source, 4);
    expect(readMarkdownFootnotes(jump(initial))).toBe(
      readMarkdownFootnotes(initial),
    );
    const changed = initial.update({
      changes: { from: source.length, insert: "新" },
    }).state;
    expect(readMarkdownFootnotes(changed)).not.toBe(
      readMarkdownFootnotes(initial),
    );
  });

  it("works read-only and preserves navigation-free undo/redo of actual edits", () => {
    const source = "正文[^a]\n\n[^a]: 说明";
    expect(jump(state(source, 4, true)).selection.main.head).toBe(
      source.indexOf("说明"),
    );
    let current = state(source, 4);
    const view = {
      get state() {
        return current;
      },
      dispatch(spec: TransactionSpec) {
        current = current.update(spec).state;
      },
    } as unknown as EditorView;
    current = jump(current);
    const at = current.selection.main.head;
    current = current.update({
      changes: { from: at, insert: "新" },
      selection: { anchor: at + 1 },
      userEvent: "input.type",
    }).state;
    current = jump(current);
    expect(undo(view)).toBe(true);
    expect(current.doc.toString()).toBe(source);
    expect(redo(view)).toBe(true);
    expect(current.doc.toString()).toBe(source.replace("说明", "新说明"));
  });

  it.each([
    "| H | N |\n| --- | --- |\n| 中文[^a] | 保留 |",
    "> - | H | N |\n>   | --- | --- |\n>   | 中文[^a] | 保留 |",
  ])("restores the current parsed cell after a return: %s", (table) => {
    const source = table + "\n\n[^a]: 说明";
    let current = state(source, source.indexOf("[^a]") + 3);
    current = current.update({
      effects: StateEffect.appendConfig.of(previewCellState),
    }).state;
    const tree = ensureSyntaxTree(current, current.doc.length, 1000)!;
    let node = tree.resolve(source.indexOf("中文"), 1);
    while (node.parent && node.name !== "Table") node = node.parent;
    current = current.update({
      effects: editPreviewCell.of({
        from: node.from,
        to: node.to,
        row: 1,
        column: 0,
      }),
    }).state;
    current = jump(current, current.selection.main.head, true);
    expect(current.field(previewCellState)).toBeNull();
    current = jump(current);
    expect(current.field(previewCellState)).toMatchObject({
      from: node.from,
      to: node.to,
      row: 1,
      column: 0,
    });
    expect(current.selection.main.head).toBe(source.indexOf("[^a]") + 4);
  });

  it.each([
    "正文[^missing]",
    "[^a]: 无引用",
    "`[^a]`\n\n[^a]: 说明",
    "$[^a]$\n\n[^a]: 说明",
    "![^a](x)\n\n[^a]: 说明",
    "\\[^a]\n\n[^a]: 说明",
    "[链接](path/[^a])\n\n[^a]: 说明",
    "---\nvalue: '[^a]'\n---\n\n[^a]: 说明",
  ])("does not navigate a missing or literal reference: %s", (source) => {
    const at = source.indexOf("[^") + 2;
    expect(createMarkdownFootnoteNavigation(state(source, at))).toBeNull();
  });

  it("honors the feature flag and rejects invalid lookup positions", () => {
    const source = "正文[^a]\n\n[^a]: 说明";
    const disabled = createSourceEditorState({
      text: source,
      markdownProfile: createMarkdownProfile({ footnotes: false }),
    });
    expect(createMarkdownFootnoteNavigation(disabled, 4)).toBeNull();
    expect(createMarkdownFootnoteNavigation(state(source), -1)).toBeNull();
    expect(
      createMarkdownFootnoteNavigation(state(source), source.length + 1),
    ).toBeNull();
  });
});
