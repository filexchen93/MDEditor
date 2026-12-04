import { describe, expect, it } from "vitest";
import {
  EditorSelection,
  EditorState,
  StateEffect,
  type Transaction,
} from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { undo, redo, undoDepth } from "@codemirror/commands";
import { createSourceEditorState } from "./source-editor.js";
import {
  canEditCodeFenceInfo,
  prepareCodeFenceInfo,
  createCodeFenceInfoEdit,
  createCodeFenceSelectionRestore,
  replaceCodeFenceLanguage,
  prepareTypedCodeFenceEnter,
  reusableCodeLanguage,
  validateCodeFenceInfo,
} from "./code-language.js";

function sample(
  prefix = "",
  marker = "````",
  info = '  javascript\t title="例子"  ',
) {
  const continuation = prefix.replace("- ", "  ");
  return (
    "\uFEFF前文\n\n" +
    [
      marker + info,
      'const 消息 = "你好🙂";',
      "console.log(消息);",
      marker + marker[0],
    ]
      .map((line, index) => (index === 0 ? prefix : continuation) + line)
      .join("\n") +
    "\n\n后文\n"
  );
}
function selected(text: string, lineSeparator: "\n" | "\r\n" = "\n") {
  let state = createSourceEditorState({
    text: text.replaceAll("\n", lineSeparator),
    lineSeparator,
  });
  const at = text.indexOf("你好🙂");
  state = state.update({
    selection: EditorSelection.range(at + 2, at + 1),
  }).state;
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  return state;
}
function prepared(state: EditorState, range?: { from: number; to: number }) {
  const target = prepareCodeFenceInfo(state, range);
  expect(target).not.toBeNull();
  return target!;
}
function history(state: EditorState) {
  return {
    get state() {
      return state;
    },
    dispatch(transaction: Transaction) {
      state = transaction.state;
    },
  };
}

describe("defaults for handwritten code fences", () => {
  function at(text: string, language = "python", caret = text.length) {
    return createSourceEditorState({
      text,
      defaultCodeLanguage: language,
      applyCodeLanguageToTypedFences: true,
    }).update({ selection: EditorSelection.cursor(caret) }).state;
  }

  it.each([
    ["```", "```python\n", undefined],
    ["> - ~~~~  ", "> - ~~~~python  \n>   ", undefined],
    ["  ```\n段落", "  ```python\n  \n段落", 5],
  ])(
    "applies the default after the actual opening mark in %s",
    (text, expected, caret) => {
      const state = at(text, "python", caret);
      const command = prepareTypedCodeFenceEnter(state);
      expect(command?.transaction).toBeDefined();
      const view = history(state.update(command!.transaction!).state);
      expect(view.state.sliceDoc()).toBe(expected);
      expect(undo(view)).toBe(true);
      expect(view.state.sliceDoc()).toBe(text);
    },
  );

  it("remembers explicitly typed language identifiers without touching metadata", () => {
    const info = '```C++ title="示例"';
    expect(prepareTypedCodeFenceEnter(at(info))).toEqual({ recent: "c++" });
    expect(reusableCodeLanguage("mermaid graph")).toBe("");
    expect(reusableCodeLanguage("`bad`")).toBe("");
  });

  it.each([
    ["```\nbody\n```", 3],
    ["```js\nbody\n```", 14],
    ["    ```", 7],
    ["```md\n~~~", 9],
    ["<pre>\n```", 9],
  ])(
    "leaves an existing close, literal code or HTML alone in %s",
    (text, caret) => {
      expect(prepareTypedCodeFenceEnter(at(text, "python", caret))).toBeNull();
    },
  );
});

describe("code fence language", () => {
  for (const prefix of ["", "> ", "- ", "> - "])
    for (const marker of ["````", "~~~~"])
      for (const separator of ["\n", "\r\n"] as const)
        it(`locally changes ${JSON.stringify(prefix)} ${marker} ${JSON.stringify(separator)} and restores exact source and selection`, () => {
          const text = sample(prefix, marker),
            state = selected(text, separator),
            target = prepared(state);
          expect(target.info).toBe('javascript\t title="例子"');
          expect(canEditCodeFenceInfo(state)).toBe(true);
          const nextInfo = replaceCodeFenceLanguage(target.info, "typescript"),
            spec = createCodeFenceInfoEdit(state, target, nextInfo)!;
          const result = state.update(spec),
            expected = text.replace(
              'javascript\t title="例子"',
              'typescript\t title="例子"',
            );
          expect(result.state.sliceDoc()).toBe(
            expected.replaceAll("\n", separator),
          );
          expect(
            result.state.sliceDoc(
              result.newSelection.main.from,
              result.newSelection.main.to,
            ),
          ).toBe("好");
          expect(result.newSelection.main.anchor).toBeGreaterThan(
            result.newSelection.main.head,
          );
          const edits: { from: number; to: number; insert: string }[] = [];
          result.changes.iterChanges((from, to, _from, _to, insert) => {
            edits.push({ from, to, insert: insert.toString() });
          });
          expect(edits).toEqual([
            {
              from: text.indexOf("javascript"),
              to: text.indexOf("javascript") + 4,
              insert: "type",
            },
          ]);
          const view = history(result.state);
          expect(undo(view)).toBe(true);
          expect(view.state.sliceDoc()).toBe(text.replaceAll("\n", separator));
          expect(view.state.selection.eq(state.selection)).toBe(true);
          expect(redo(view)).toBe(true);
          expect(view.state.sliceDoc()).toBe(
            expected.replaceAll("\n", separator),
          );
        });
  it.each(["``` \t\n\n```", "~~~~\t  \n~~~~~", "```"])(
    "adds a language while retaining all existing padding in %s",
    (text) => {
      let state = createSourceEditorState({ text });
      expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
      state = state.update({ selection: { anchor: 0 } }).state;
      const target = prepared(state);
      expect(target.info).toBe("");
      const next = state.update(
        createCodeFenceInfoEdit(state, target, "自定义-lang")!,
      ).state;
      const size = text.startsWith("~~~~") ? 4 : 3;
      expect(next.doc.toString()).toBe(
        text.slice(0, size) + "自定义-lang" + text.slice(size),
      );
    },
  );
  it("clears the visible fence info without changing surrounding whitespace or body", () => {
    const text = sample(),
      state = selected(text),
      target = prepared(state),
      next = state.update(createCodeFenceInfoEdit(state, target, "")!).state;
    expect(next.doc.toString()).toBe(
      text.replace('javascript\t title="例子"', ""),
    );
  });
  it("same info restores selection without adding a document revision or history", () => {
    const state = selected(sample()),
      target = prepared(state),
      moved = state.update({ selection: { anchor: 0 } }).state,
      result = moved.update(
        createCodeFenceInfoEdit(moved, target, target.info)!,
      );
    expect(result.docChanged).toBe(false);
    expect(result.newSelection.eq(state.selection)).toBe(true);
    expect(undoDepth(result.state)).toBe(0);
  });
  it("maps all carets and restores the full snapshot on cancel", () => {
    const text = sample();
    let state = selected(text).update({
      effects: StateEffect.appendConfig.of(
        EditorState.allowMultipleSelections.of(true),
      ),
    }).state;
    const at = text.indexOf("你好🙂");
    state = state.update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(1),
          EditorSelection.range(at + 2, at + 1),
          EditorSelection.cursor(text.indexOf("后文")),
        ],
        1,
      ),
    }).state;
    const target = prepared(state),
      moved = state.update({ selection: { anchor: 0 } }).state;
    expect(
      moved
        .update(createCodeFenceSelectionRestore(moved, target)!)
        .newSelection.eq(state.selection),
    ).toBe(true);
    const changed = moved.update(
      createCodeFenceInfoEdit(moved, target, "c++")!,
    );
    expect(changed.newSelection.eq(state.selection.map(changed.changes))).toBe(
      true,
    );
  });
  it("a block button can target a different fence; apply focuses its body and undo restores the old selection", () => {
    const text = sample(),
      initial = selected(text),
      range = prepared(initial);
    const state = initial.update({
      selection: EditorSelection.range(0, 2),
    }).state;
    const target = prepared(state, range),
      next = state.update(
        createCodeFenceInfoEdit(state, target, "python")!,
      ).state;
    expect(next.doc.lineAt(next.selection.main.head).text).toContain(
      "const 消息",
    );
    const view = history(next);
    expect(undo(view)).toBe(true);
    expect(view.state.selection.eq(state.selection)).toBe(true);
  });
  it("rejects a stale document even when the edit is outside the block", () => {
    const state = selected(sample()),
      target = prepared(state),
      changed = state.update({ changes: { from: 0, insert: "新" } }).state;
    expect(createCodeFenceInfoEdit(changed, target, "json")).toBeNull();
    expect(createCodeFenceSelectionRestore(changed, target)).toBeNull();
  });
  it.each([
    "line\nbreak",
    "line\rbreak",
    "a\u0000b",
    "a\u2028b",
    "x".repeat(4097),
    "`invalid",
  ])("rejects invalid info %s without editing", (info) => {
    const state = selected(sample()),
      target = prepared(state);
    expect(validateCodeFenceInfo(target, info)).not.toBeNull();
    expect(createCodeFenceInfoEdit(state, target, info)).toBeNull();
  });
  it("tilde fences accept backticks in metadata and do not change delimiters", () => {
    const text = sample("", "~~~~"),
      state = selected(text),
      target = prepared(state),
      info = "c# title=`示例`",
      next = state.update(createCodeFenceInfoEdit(state, target, info)!).state;
    expect(next.doc.toString()).toBe(text.replace(target.info, info));
  });
  it.each(["普通文字", "`inline`", "    indented code"])(
    "does not offer a language for %s",
    (text) => {
      const state = createSourceEditorState({ text });
      expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
      expect(canEditCodeFenceInfo(state)).toBe(false);
      expect(prepareCodeFenceInfo(state)).toBeNull();
    },
  );
  it("rejects read-only states, cross-block selections and forged targets", () => {
    const state = selected(sample()),
      target = prepared(state);
    expect(
      prepareCodeFenceInfo(
        createSourceEditorState({ text: sample(), readOnly: true }),
        target,
      ),
    ).toBeNull();
    expect(
      createCodeFenceInfoEdit(
        createSourceEditorState({ text: sample(), readOnly: true }),
        target,
        "js",
      ),
    ).toBeNull();
    expect(
      prepareCodeFenceInfo(
        state.update({ selection: EditorSelection.range(0, state.doc.length) })
          .state,
      ),
    ).toBeNull();
    expect(createCodeFenceInfoEdit(state, { ...target }, "js")).toBeNull();
  });
  it("language quick choices retain authored metadata and allow explicit clearing", () => {
    expect(replaceCodeFenceLanguage('js\t title="x"  ', "python")).toBe(
      'python\t title="x"  ',
    );
    expect(replaceCodeFenceLanguage("", "text")).toBe("text");
    expect(replaceCodeFenceLanguage('js title="x"', "")).toBe("");
  });
  for (const prefix of ["", "> - "])
    for (const info of ["~~~~", "~custom"])
      it(`separates tilde-leading info from an adjacent fence in ${JSON.stringify(prefix)} ${info}`, () => {
        const text = sample(prefix, "~~~~", "javascript"),
          state = selected(text),
          target = prepared(state);
        const next = state.update(
          createCodeFenceInfoEdit(state, target, info)!,
        ).state;
        expect(next.doc.toString()).toBe(
          text.replace("~~~~javascript", "~~~~ " + info),
        );
        expect(ensureSyntaxTree(next, next.doc.length, 1000)).not.toBeNull();
        expect(prepared(next).info).toBe(info);
        expect(next.doc.toString().endsWith("\n\n后文\n")).toBe(true);
      });
});
