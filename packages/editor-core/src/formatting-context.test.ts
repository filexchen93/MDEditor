import { describe, expect, it, vi } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { createSourceEditorState } from "./source-editor.js";
import { findTablePosition, getTableFormattingFeedback } from "./table.js";

function context(text: string, anchor: number, head = anchor) {
  const state = createSourceEditorState({ text });
  // These cases assert parsed semantics; browser tests cover parse scheduling.
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  return getMarkdownFormattingContext(
    state.update({ selection: EditorSelection.single(anchor, head) }).state,
  );
}
describe("formatting context", () => {
  it("summarizes the authored alignment of the caret and the selected preview columns", () => {
    const text =
      "> - | 名称 | 数量 | 单位 |\n>   | :--- | ---: | --- |\n>   | 示例 | 8 | 件 |";
    const initial = createSourceEditorState({ text });
    expect(ensureSyntaxTree(initial, text.length, 1000)).not.toBeNull();
    const state = initial.update({
      selection: { anchor: text.indexOf("8") },
    }).state;
    expect(getMarkdownFormattingContext(state).tableAlignment).toEqual({
      columnCount: 1,
      pressed: { default: false, left: false, center: false, right: true },
    });
    const position = findTablePosition(state)!;
    const owner = {
      from: position.from,
      to: position.to,
      row: 1,
      column: 1,
      selecting: true,
      anchorColumn: 0,
    };
    const alignment = getMarkdownFormattingContext(state, owner).tableAlignment;
    expect(alignment).toEqual({
      columnCount: 2,
      pressed: { default: false, left: "mixed", center: false, right: "mixed" },
    });
    expect(
      getMarkdownFormattingContext(state, { ...owner, anchorColumn: 3 })
        .tableAlignment,
    ).toBeUndefined();
  });
  it("only reads the header, delimiter and caret row for alignment feedback in a long nested table", () => {
    const rows = Array.from(
      { length: 1000 },
      (_, index) => `>   | row-${index} | value-${index} |`,
    );
    const text = ["> - | 名称 | 数量 |", ">   | :--- | ---: |", ...rows].join(
      "\n",
    );
    const initial = createSourceEditorState({ text });
    expect(ensureSyntaxTree(initial, text.length, 1000)).not.toBeNull();
    const state = initial.update({
      selection: { anchor: text.indexOf("value-500") },
    }).state;
    const inspectedLines = [1, 2, 503].map((number) => state.doc.line(number));
    const reads = vi.spyOn(state.doc, "sliceString");
    try {
      expect(
        getTableFormattingFeedback(state).tableAlignment?.pressed.right,
      ).toBe(true);
      expect(reads).toHaveBeenCalled();
      for (const [from, to] of reads.mock.calls)
        expect(
          inspectedLines.some(
            (line) => from >= line.from && to !== undefined && to <= line.to,
          ),
        ).toBe(true);
    } finally {
      reads.mockRestore();
    }
  });
  for (const prefix of ["> ", "> > ", "- > ", "> - "])
    for (let level = 1; level <= 6; level++)
      it(`reports parsed heading ${level} inside ${prefix}`, () => {
        const text = `${prefix}${"#".repeat(level)} 标题`;
        expect(context(text, text.indexOf("标题")).heading).toBe(level);
        expect(context(text, text.indexOf("标题")).active).toMatchObject({
          [`heading${level}`]: true,
        });
      });
  it.each(["===", "---"])(
    "reports Setext heading %s including its underline",
    (mark) => {
      const text = `> 标题\n> ${mark}`;
      const level = mark === "===" ? 1 : 2;
      expect(context(text, text.indexOf("标题")).heading).toBe(level);
      expect(context(text, 0, text.length).heading).toBe(level);
    },
  );
  it.each([
    [
      "- first\n  continuation\n\n  later",
      "later",
      {
        bulletList: true,
        orderedList: false,
        taskList: false,
        blockquote: false,
      },
    ],
    [
      "> 7. first\n>\n>    later",
      "later",
      {
        bulletList: false,
        orderedList: true,
        taskList: false,
        blockquote: true,
      },
    ],
    [
      "> - [x] first\n>\n>   later",
      "later",
      {
        bulletList: false,
        orderedList: false,
        taskList: true,
        blockquote: true,
      },
    ],
    [
      "- [x] first\n  - child\n    continuation",
      "continuation",
      {
        bulletList: true,
        orderedList: false,
        taskList: false,
        blockquote: false,
      },
    ],
    [
      "- first\nlazy",
      "lazy",
      {
        bulletList: true,
        orderedList: false,
        taskList: false,
        blockquote: false,
      },
    ],
  ])("reports the nearest list identity in %s", (text, target, expected) => {
    expect(context(text, text.indexOf(target)).active).toMatchObject(expected);
  });
  it.each([
    "> ```md\n> # literal\n> - item\n> ```",
    "- first\n\n  ```md\n  # literal\n  ```",
    "> - first\n>\n>   ```md\n>   # literal\n>   ```",
    "> > ~~~md\n> > # literal\n> > ~~~",
  ])(
    "recognizes nested literal code rather than its prefixes in %s",
    (text) => {
      const result = context(text, text.indexOf("literal"));
      expect(result.heading).toBe(0);
      expect(result.active).toMatchObject({
        codeBlock: true,
        bulletList: false,
        orderedList: false,
        taskList: false,
      });
    },
  );
  it("recognizes a blank body line inside quoted code", () => {
    const text = "> ```\n> first\n> \n> last\n> ```";
    expect(context(text, text.indexOf("> \n") + 2).active.codeBlock).toBe(true);
  });
  it("omits protected math even when it is inside a styled ancestor", () => {
    const text = "**AB $x*y$ CD**";
    expect(context(text, 6, 9).active).toMatchObject({
      bold: false,
      italic: false,
      inlineCode: false,
    });
    expect(context(text, 7).active.bold).toBe(false);
    expect(context(text, 0, text.length).active.bold).toBe(true);
  });
  it("ignores table skeletons, fenced code and image references in whole-block text feedback", () => {
    const text =
      "# **A**\n\n| **B** | **C** |\n| --- | --- |\n| **D** | **E** |\n\n```\nplain code\n```\n\n![image](image.png)";
    expect(context(text, 0, text.length).active.bold).toBe(true);
    expect(
      context(text.replace("**D**", "D"), 0, text.length - 4).active.bold,
    ).toBe("mixed");
  });
  it("reports nested styles, mixed selections and escaped literal markers", () => {
    expect(context("***中文*** and plain", 3, 5).active).toMatchObject({
      bold: true,
      italic: true,
      inlineCode: false,
    });
    expect(context("**中文** and plain", 2, 15).active.bold).toBe("mixed");
    expect(context("\\*literal\\*", 4).active.italic).toBe(false);
    expect(context("`**code**`", 3).active).toMatchObject({
      bold: false,
      italic: false,
      inlineCode: true,
    });
    const blocks = "# **标题**\n\n- **清单**";
    expect(context(blocks, 0, blocks.length).active.bold).toBe(true);
  });
  it("recognizes all heading levels and excludes the final unselected line", () => {
    expect(context("###### 中文\nplain", 7).heading).toBe(6);
    expect(context("## one\nplain", 0, 7).heading).toBe(2);
    expect(context("## one\nplain", 0, 8).heading).toBe("mixed");
    expect(context("", 0).heading).toBe(0);
    expect(context("\n\n", 0, 2).active).toMatchObject({
      codeBlock: false,
      taskList: false,
      bulletList: false,
      blockquote: false,
    });
  });
  it("distinguishes tasks from ordinary lists and suppresses code markers", () => {
    expect(context("- [x] done", 7).active).toMatchObject({
      taskList: true,
      bulletList: false,
      orderedList: false,
    });
    expect(context("- one\n\nplain", 0, 12).active.bulletList).toBe("mixed");
    expect(context("```md\n# literal\n- item\n```", 9).active).toMatchObject({
      codeBlock: true,
      bulletList: false,
    });
    expect(context("```md\n# literal\n```", 9).heading).toBe(0);
  });
  it("combines multiple carets and bounds huge selections", () => {
    const state = createSourceEditorState({ text: "**one** plain" });
    const selected = state.update({
      selection: EditorSelection.create([
        EditorSelection.cursor(3),
        EditorSelection.cursor(10),
      ]),
    }).state;
    expect(getMarkdownFormattingContext(selected).active.bold).toBe("mixed");
    const text = "plain\n".repeat(600);
    expect(context(text, 0, text.length).heading).toBe("mixed");
  });
});
