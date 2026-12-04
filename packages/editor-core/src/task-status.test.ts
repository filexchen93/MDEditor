import { describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { undo } from "@codemirror/commands";
import { createSourceEditorState } from "./source-editor.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { getTaskStatusAvailability } from "./task-status.js";

function selected(text: string, anchor: number, head = anchor) {
  const state = createSourceEditorState({ text });
  ensureSyntaxTree(state, state.doc.length, 1000);
  return state.update({ selection: EditorSelection.single(anchor, head) })
    .state;
}

describe("task status commands", () => {
  for (const prefix of ["", "> "])
    for (const all of [false, true])
      it(`keeps an unselected parent intact for nested line ranges all=${all} prefix=${JSON.stringify(prefix)}`, () => {
        const parent = prefix + "- [ ] 父任务",
          child = prefix + "  - [ ] 子任务";
        const text = parent + "\n" + child + "\n" + prefix + "    续行";
        const state = selected(text, all ? 0 : parent.length + 1, text.length);
        const next = state.update(
          createMarkdownFormattingTransaction(state, "taskComplete"),
        );
        expect(next.state.doc.toString()).toBe(
          (all ? parent.replace("[ ]", "[x]") : parent) +
            "\n" +
            child.replace("[ ]", "[x]") +
            "\n" +
            prefix +
            "    续行",
        );
        expect(next.state.selection.toJSON()).toEqual(state.selection.toJSON());
      });
  it("deduplicates multiple carets and keeps the main selection", () => {
    const text = "- [ ] 第一项\n- [ ] 第二项";
    const initial = selected(text, 6);
    const state = initial.update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(6),
          EditorSelection.cursor(7),
          EditorSelection.cursor(text.length),
        ],
        2,
      ),
    }).state;
    const next = state.update(
      createMarkdownFormattingTransaction(state, "taskComplete"),
    );
    expect(next.state.doc.toString()).toBe(text.replaceAll("[ ]", "[x]"));
    expect(next.state.selection.toJSON()).toEqual(state.selection.toJSON());
  });
  it("reports action availability and does not re-write uppercase checked markers", () => {
    const state = selected("- [X] 已完成", 8);
    expect(getTaskStatusAvailability(state)).toEqual({
      complete: false,
      incomplete: true,
    });
    expect(
      state.update(createMarkdownFormattingTransaction(state, "taskComplete"))
        .docChanged,
    ).toBe(false);
  });
  it("does not edit a read-only document", () => {
    const base = createSourceEditorState({
      text: "- [ ] 只读",
      readOnly: true,
    });
    const state = base.update({ selection: EditorSelection.single(7) }).state;
    expect(getTaskStatusAvailability(state)).toEqual({
      complete: false,
      incomplete: false,
    });
    expect(
      state.update(createMarkdownFormattingTransaction(state, "taskComplete"))
        .docChanged,
    ).toBe(false);
  });
  for (const prefix of ["- ", "+\t", "3. ", "> - ", "  * "])
    it(`changes only the checkbox character in ${JSON.stringify(prefix)}`, () => {
      const text = `${prefix}[ ] 中文🙂 **任务**`;
      const state = selected(text, text.indexOf("任务"));
      const next = state.update(
        createMarkdownFormattingTransaction(state, "taskComplete"),
      );
      expect(next.state.doc.toString()).toBe(text.replace("[ ]", "[x]"));
      expect(next.state.selection.toJSON()).toEqual(state.selection.toJSON());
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
    });

  it("marks a reversed mixed selection together, preserving unselected tasks and syntax", () => {
    const text = "- [ ] 一\n- [X] 二\n- 普通\n- [ ] 三";
    const state = selected(text, text.indexOf("- [ ] 三"), 0);
    const done = state.update(
      createMarkdownFormattingTransaction(state, "taskComplete"),
    ).state;
    expect(done.doc.toString()).toBe("- [x] 一\n- [X] 二\n- 普通\n- [ ] 三");
    expect(done.selection.toJSON()).toEqual(state.selection.toJSON());
    const undone = done.update(
      createMarkdownFormattingTransaction(done, "taskIncomplete"),
    ).state;
    expect(undone.doc.toString()).toBe("- [ ] 一\n- [ ] 二\n- 普通\n- [ ] 三");
  });

  it("recognizes a task continuation without changing its nested task", () => {
    const text = "- [ ] 第一行\n  续行\n  - [ ] 子任务";
    const state = selected(text, text.indexOf("续行"));
    expect(
      state
        .update(createMarkdownFormattingTransaction(state, "taskComplete"))
        .state.doc.toString(),
    ).toBe(text.replace("[ ]", "[x]"));
  });

  for (const text of [
    "普通 [ ] 文字",
    "```\n- [ ] 代码\n```",
    "    - [ ] 缩进代码",
    "- 项目\n\n  ```\n  - [ ] 代码\n  ```",
  ])
    it(`does not interpret literal checkboxes in ${JSON.stringify(text)}`, () => {
      const state = selected(text, text.indexOf("[ ]") + 1);
      expect(
        state
          .update(createMarkdownFormattingTransaction(state, "taskComplete"))
          .state.doc.toString(),
      ).toBe(text);
    });
});
