import { EditorSelection } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import {
  prepareBlockDuplicate,
  prepareBlockMove,
  prepareSectionMove,
  prepareSectionPlacement,
  type BlockMoveDirection,
} from "./block-move.js";
import { createSourceEditorState } from "./source-editor.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

function plan(text: string, marker: string, direction: BlockMoveDirection) {
  const state = createSourceEditorState({ text, mode: "source" }).update({
    selection: EditorSelection.cursor(text.indexOf(marker)),
  }).state;
  return { state, result: prepareBlockMove(state, direction) };
}

describe("scoped list toolbar operations", () => {
  it("disables unavailable siblings at both edges and keeps moves within the list", () => {
    const text = "前言\n\n9. 首项\n10. 中项\n11. 末项\n\n后文";
    const initial = createSourceEditorState({ text });
    const first = initial.update({
      selection: EditorSelection.cursor(text.indexOf("首项")),
    }).state;
    const last = initial.update({
      selection: EditorSelection.cursor(text.indexOf("末项")),
    }).state;
    expect(getMarkdownFormattingContext(first).listItems).toEqual({
      up: false,
      down: true,
    });
    expect(getMarkdownFormattingContext(last).listItems).toEqual({
      up: true,
      down: false,
    });
    expect(prepareBlockMove(first, -1, true)).toEqual({ status: "none" });
    expect(prepareBlockMove(last, 1, true)).toEqual({ status: "none" });
    const move = prepareBlockMove(first, 1, true);
    if (move.status !== "ready") throw new Error("Missing list movement");
    expect(first.update(move.transaction).newDoc.toString()).toBe(
      "前言\n\n9. 中项\n10. 首项\n11. 末项\n\n后文",
    );
  });

  it("keeps toolbar movement and duplication from falling back to paragraphs or a table row", () => {
    for (const [text, marker] of [
      ["前言\n\n- 中间\n\n后文", "前言"],
      ["| H |\n| --- |\n| 第一格 |\n| 第二格 |", "第一格"],
    ] as const) {
      const state = createSourceEditorState({ text }).update({
        selection: EditorSelection.cursor(text.indexOf(marker)),
      }).state;
      expect(getMarkdownFormattingContext(state).listItems).toBeUndefined();
      expect(prepareBlockMove(state, 1, true)).toEqual({ status: "none" });
      expect(prepareBlockDuplicate(state, true)).toEqual({ status: "none" });
    }
  });

  it("reports a gap between disjoint selections without treating adjacent selected items as a free slot", () => {
    const text = "- 甲项\n- 乙项\n- 丙项\n- 丁项";
    const state = createSourceEditorState({ text });
    const a = text.indexOf("甲项"),
      b = text.indexOf("乙项"),
      d = text.indexOf("丁项");
    const together = state.update({
      selection: EditorSelection.create([
        EditorSelection.cursor(a),
        EditorSelection.cursor(b),
      ]),
    }).state;
    expect(getMarkdownFormattingContext(together).listItems).toEqual({
      up: false,
      down: true,
    });
    const gap = state.update({
      selection: EditorSelection.create([
        EditorSelection.cursor(a),
        EditorSelection.cursor(d),
      ]),
    }).state;
    expect(getMarkdownFormattingContext(gap).listItems).toEqual({
      up: true,
      down: true,
    });
  });
});

describe("move a Markdown chapter", () => {
  it.each([
    ["甲", "丁", "after", [1, 2, 3, 0]],
    ["甲", "丁", "before", [1, 2, 0, 3]],
    ["丁", "甲", "after", [0, 3, 1, 2]],
    ["丁", "甲", "before", [3, 0, 1, 2]],
  ] as const)(
    "places %s relative to %s (%s) without losing source or selection",
    (from, target, side, order) => {
      const prologue = "---\ntitle: 目录\n---\n\n前言\n\n";
      const sections = [
        "# 甲\n\n## 甲的子节\n\n- 子节列表",
        "# 乙\n\n> ## 引用内标题\n> 字面内容",
        "丙\n====\n\n反向选区🙂",
        "# 丁\n\n| 列 | 值 |\n| --- | --- |\n| 甲 | 乙 |",
      ];
      const original = prologue + sections.join("\n\n") + "\n";
      const selected = "反向选区🙂";
      const at = original.indexOf(selected);
      const state = createSourceEditorState({
        text: original.replaceAll("\n", "\r\n"),
        lineSeparator: "\r\n",
      }).update({
        selection: EditorSelection.single(at + selected.length, at),
      }).state;
      const result = prepareSectionPlacement(
        state,
        original.indexOf("# " + from),
        original.indexOf("# " + target),
        side,
      );
      if (result.status !== "ready") throw new Error("Expected a chapter move");
      const moved = state.update(result.transaction).state;
      expect(moved.sliceDoc()).toBe(
        (
          prologue +
          order.map((index) => sections[index]).join("\n\n") +
          "\n"
        ).replaceAll("\n", "\r\n"),
      );
      const { anchor, head } = moved.selection.main;
      expect(anchor).toBeGreaterThan(head);
      expect(moved.sliceDoc(head, anchor)).toBe(selected);
    },
  );

  it("refuses no-op destinations, subheadings, quoted headings, and another parent", () => {
    const text =
      "# 一章\n\n## 甲\n\n### 子节\n\n> ## 引用\n\n## 乙\n\n# 二章\n\n## 外部";
    const state = createSourceEditorState({ text });
    const from = text.indexOf("## 甲");
    for (const label of ["## 甲", "## 乙", "### 子节", "## 引用", "## 外部"])
      expect(
        prepareSectionPlacement(state, from, text.indexOf(label), "before"),
      ).toEqual({ status: "none" });
  });

  it.each(["前言", "甲章正文", "乙章正文", "尾段"] as const)(
    "moves the specified outline heading without retargeting the selection in %s",
    (selected) => {
      const text =
        "前言\n\n# 甲\n\n甲章正文\n\n# 乙\n\n乙章正文\n\n# 丙\n\n尾段";
      const start = text.indexOf(selected);
      const state = createSourceEditorState({ text }).update({
        selection: EditorSelection.single(start + selected.length, start),
      }).state;
      const result = prepareSectionMove(state, -1, text.indexOf("# 乙"));
      if (result.status !== "ready")
        throw new Error("Missing section movement");
      const next = state.update(result.transaction).state;
      expect(next.doc.toString()).toBe(
        "前言\n\n# 乙\n\n乙章正文\n\n# 甲\n\n甲章正文\n\n# 丙\n\n尾段",
      );
      expect(next.selection.main.anchor).toBeGreaterThan(
        next.selection.main.head,
      );
      expect(
        next.sliceDoc(next.selection.main.from, next.selection.main.to),
      ).toBe(selected);
      expect(result.transaction.scrollIntoView).toBe(false);
    },
  );

  it("rejects a nested outline heading instead of moving its enclosing chapter", () => {
    const text = "# 甲\n\n正文\n\n# 乙\n\n> ## 引用内的标题";
    const state = createSourceEditorState({ text });
    expect(prepareSectionMove(state, -1, text.indexOf("## 引用"))).toEqual({
      status: "none",
    });
  });

  it("keeps the selected fragments and active end when the outline swaps sections", () => {
    const text = "# A\n\nAA甲\n\n# B\n\n乙BB\n\n# C";
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.single(
        text.indexOf("乙") + 1,
        text.indexOf("甲"),
      ),
    }).state;
    const result = prepareSectionMove(state, -1, text.indexOf("# B"));
    if (result.status !== "ready") throw new Error("Missing section movement");
    const next = state.update(result.transaction).state;
    expect(
      next.selection.ranges.map(({ from, to }) => next.sliceDoc(from, to)),
    ).toEqual(["# B\n\n乙", "\n\n", "甲"]);
    expect(
      next.sliceDoc(next.selection.main.from, next.selection.main.to),
    ).toBe("甲");
    expect(next.selection.main.anchor).toBeGreaterThan(
      next.selection.main.head,
    );
  });

  it("moves a heading, child headings and literal blocks together with a reverse selection", () => {
    const metadata = "---\ntitle: 保留\n---\n\n前言\n\n";
    const first = "# 第一章\n\n中文🙂\n\n## 第一节\n\n```text\n# 字面标题\n```";
    const second = "# 第二章\n\n| 键 | 值 |\n| --- | --- |\n| x | 2 |";
    const tail = "# 末章\n\n尾段\n";
    const canonical = metadata + [first, second, tail].join("\n\n");
    const start = canonical.indexOf("中文🙂");
    const state = createSourceEditorState({
      text: canonical.replaceAll("\n", "\r\n"),
      lineSeparator: "\r\n",
    }).update({
      selection: EditorSelection.single(start + "中文🙂".length, start),
    }).state;
    const result = prepareSectionMove(state, 1);
    if (result.status !== "ready") throw new Error("Missing section movement");
    const next = state.update(result.transaction).state;
    expect(next.sliceDoc()).toBe(
      (metadata + [second, first, tail].join("\n\n")).replaceAll("\n", "\r\n"),
    );
    expect(next.selection.main.anchor).toBeGreaterThan(
      next.selection.main.head,
    );
    expect(
      next.sliceDoc(next.selection.main.from, next.selection.main.to),
    ).toBe("中文🙂");
  });

  it("moves Setext subsections within their parent", () => {
    const first = "第一节\n----\n\n首节文字";
    const second = "## 第二节\n\n下节文字\n\n### 补充\n\n详情";
    const text = "# 父章\n\n" + first + "\n\n" + second + "\n\n# 末章";
    const at = text.indexOf("下节文字");
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.cursor(at),
    }).state;
    const result = prepareSectionMove(state, -1);
    if (result.status !== "ready") throw new Error("Missing section movement");
    const next = state.update(result.transaction).state;
    expect(next.doc.toString()).toBe(
      "# 父章\n\n" + second + "\n\n" + first + "\n\n# 末章",
    );
    expect(next.selection.main.head).toBe(
      next.doc.toString().indexOf("下节文字"),
    );
  });

  it("keeps a selection ending at the next heading out of the following section", () => {
    const text = "# A\n\n正文\n\n\n\n# B\n\n短文\n# C";
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.single(0, text.indexOf("# B")),
    }).state;
    const result = prepareSectionMove(state, 1);
    if (result.status !== "ready") throw new Error("Missing section movement");
    const next = state.update(result.transaction).state;
    expect(next.doc.toString()).toBe("# B\n\n短文\n\n\n\n# A\n\n正文\n# C");
    expect(
      next.sliceDoc(next.selection.main.from, next.selection.main.to),
    ).toBe("# A\n\n正文\n");
  });

  it.each([
    ["# A\n\n## 子节一\n\n# B\n\n## 子节二", "子节二", -1],
    ["# A\n\n首章\n\n# B", "首章", -1],
    ["# A\n\n正文\n\n# B\n\n```text\n未闭合", "未闭合", -1],
  ] as const)(
    "avoids moving across hierarchy or creating invalid Markdown in %s",
    (text, marker, direction) => {
      const state = createSourceEditorState({ text }).update({
        selection: EditorSelection.cursor(text.indexOf(marker)),
      }).state;
      expect(prepareSectionMove(state, direction).status).toBe("none");
    },
  );
});

describe("duplicate a Markdown block in place", () => {
  it.each([
    [
      "首行 中文🙂\n第二行\n\n末段",
      "中文",
      "首行 中文🙂\n第二行\n\n首行 中文🙂\n第二行\n\n末段",
    ],
    [
      "- 第一项\n  - 子项\n- 下一项",
      "第一",
      "- 第一项\n  - 子项\n- 第一项\n  - 子项\n- 下一项",
    ],
    ["2) 第一\n3) 第二", "第一", "2) 第一\n2) 第一\n3) 第二"],
    [
      "> 原段\n>\n> 尾段\n\n末段",
      "原段",
      "> 原段\n>\n> 原段\n>\n> 尾段\n\n末段",
    ],
    [
      "```js\na()\n```\n尾段",
      "a()",
      "```js\na()\n```\n\n```js\na()\n```\n尾段",
    ],
    ["$$\nx^2\n$$\n\n尾段", "x^2", "$$\nx^2\n$$\n\n$$\nx^2\n$$\n\n尾段"],
    [
      "| A | B |\n| --- | ---: |\n|**甲**|  5  |\n| 乙 | 6 |",
      "甲",
      "| A | B |\n| --- | ---: |\n|**甲**|  5  |\n|**甲**|  5  |\n| 乙 | 6 |",
    ],
  ])(
    "copies exact syntax and maps the caret into the copy of %s",
    (text, marker, expected) => {
      const state = createSourceEditorState({ text, mode: "source" }).update({
        selection: EditorSelection.cursor(text.indexOf(marker)),
      }).state;
      const plan = prepareBlockDuplicate(state);
      expect(plan.status).toBe("ready");
      if (plan.status !== "ready")
        throw new Error("Missing duplication transaction");
      const next = state.update(plan.transaction).state;
      expect(next.doc.toString()).toBe(expected);
      expect(next.selection.main.head).toBe(expected.lastIndexOf(marker));
    },
  );

  it("duplicates a multi-block backward selection, keeping its direction and relative endpoints", () => {
    const text = "First\n\nSecond\n\nTail";
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.single(11, 1),
    }).state;
    const plan = prepareBlockDuplicate(state);
    if (plan.status !== "ready") throw new Error("Missing duplicate");
    const next = state.update(plan.transaction).state;
    expect(next.doc.toString()).toBe(
      "First\n\nSecond\n\nFirst\n\nSecond\n\nTail",
    );
    expect(next.selection.main).toEqual(EditorSelection.range(26, 16));
  });

  it.each([
    ["---\ntitle: 中文\n---\n\n正文", "title"],
    ["正文[^a]\n\n[^a]: 注释\n\n末段", "注释"],
    ["[a]: ./x.md\n\n[a]", "x.md"],
    ["- 原项\n\n  [a]: ./x.md\n\n- 末项", "原项"],
    ["| Header | B |\n| --- | --- |\n| x | y |", "Header"],
  ])("protects named definitions and special rows in %s", (text, marker) => {
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.cursor(text.indexOf(marker)),
    }).state;
    expect(prepareBlockDuplicate(state).status).toBe("none");
  });
});

describe("move a Markdown block", () => {
  it.each([
    [
      "First line\ncontinues.\n\nSecond.\n\nThird.",
      "continues",
      1,
      "Second.\n\nFirst line\ncontinues.\n\nThird.",
    ],
    ["First.\n\nSecond.\n\nThird.", "Third", -1, "First.\n\nThird.\n\nSecond."],
    [
      "Intro\n- list item\n  continued\n\nEnd.",
      "Intro",
      1,
      "- list item\n  continued\n\nIntro\n\nEnd.",
    ],
    [
      "Intro\n# Middle\nBody\n\nTail.",
      "Middle",
      1,
      "Intro\n\nBody\n# Middle\n\nTail.",
    ],
    [
      "- One\n  - Child\n- Two\n- End",
      "One",
      1,
      "- Two\n- One\n  - Child\n- End",
    ],
    [
      "9. First\n   continued\n   - child\n10. Second\n    content\n11. End",
      "First",
      1,
      "9. Second\n   content\n10. First\n    continued\n    - child\n11. End",
    ],
    ["> One.\n>\n> Two.\n\nAfter.", "Two", -1, "> Two.\n>\n> One.\n\nAfter."],
    [
      "- > One.\n  >\n  > Two.\n- Tail.",
      "Two",
      -1,
      "- > Two.\n  >\n  > One.\n- Tail.",
    ],
    [
      "Before.\n\n> Quote.\n\nAfter.",
      "Quote",
      -1,
      "> Quote.\n\nBefore.\n\nAfter.",
    ],
    [
      "Before.\n\n```js\nlet a = 1;\nlet b = 2;\n```\n\nAfter.",
      "let b",
      1,
      "Before.\n\nAfter.\n\n```js\nlet a = 1;\nlet b = 2;\n```",
    ],
    [
      "Before.\n\n$$\nx+y\n\nz\n$$\n\nAfter.",
      "x+y",
      -1,
      "$$\nx+y\n\nz\n$$\n\nBefore.\n\nAfter.",
    ],
    [
      "Before.\n\n[^note]: Definition\n\n    Continued.\n\nAfter.",
      "Continued.",
      -1,
      "[^note]: Definition\n\n    Continued.\n\nBefore.\n\nAfter.",
    ],
    [
      "| A | B |\n| --- | --- |\n| first | value |\n| next | keep |",
      "value",
      1,
      "| A | B |\n| --- | --- |\n| next | keep |\n| first | value |",
    ],
  ] as const)(
    "moves the whole owner in %s",
    (text, marker, direction, expected) => {
      const { state, result } = plan(text, marker, direction);
      expect(result.status).toBe("ready");
      if (result.status === "ready") {
        const moved = state.update(result.transaction).state;
        expect(moved.doc.toString()).toBe(expected);
        if (!text.startsWith("|"))
          expect(moved.selection.main.head).toBe(expected.indexOf(marker));
      }
    },
  );

  it("moves a backward selection of multiple paragraphs as one block", () => {
    const text = "First.\n\nSecond.\n\nThird.\n\nFinal.";
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.range(
        text.indexOf("Third.") + "Third.".length,
        text.indexOf("Second."),
      ),
    }).state;
    const result = prepareBlockMove(state, -1);
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      const moved = state.update(result.transaction).state;
      expect(moved.doc.toString()).toBe(
        "Second.\n\nThird.\n\nFirst.\n\nFinal.",
      );
      expect(moved.selection.main.head).toBe(0);
      expect(
        moved.sliceDoc(moved.selection.main.from, moved.selection.main.to),
      ).toBe("Second.\n\nThird.");
    }
  });

  it("moves disjoint carets one sibling at a time", () => {
    const text = "A.\n\nB.\n\nC.\n\nD.\n\nE.";
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("B.")),
          EditorSelection.cursor(text.indexOf("D.")),
        ],
        1,
      ),
    }).state;
    const result = prepareBlockMove(state, -1);
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      const moved = state.update(result.transaction).state;
      expect(moved.doc.toString()).toBe("B.\n\nA.\n\nD.\n\nC.\n\nE.");
      expect(moved.selection.ranges.map((range) => range.head)).toEqual([0, 8]);
      expect(moved.selection.main.head).toBe(8);
    }
  });

  it.each([
    ["First.\ncontinued.\n\nAfter.", "continued", -1],
    ["---\ntitle: Draft\n---\n\nFirst.\n\nSecond.", "First", -1],
    ["First.\n\n```\nUnfinished", "Unfinished", -1],
    ["- First\n- Second\n\nAfter.", "First", -1],
    ["> [!NOTE]\n> Lead.\n>\n> Body.", "Body", -1],
  ] as const)("protects the boundary in %s", (text, marker, direction) => {
    expect(plan(text, marker, direction).result.status).toBe("none");
  });

  it("leaves a read-only document alone", () => {
    const state = createSourceEditorState({
      text: "One.\n\nTwo.",
      readOnly: true,
    });
    expect(prepareBlockMove(state, 1).status).toBe("none");
  });
});
