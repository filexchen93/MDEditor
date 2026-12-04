import { expect, it } from "vitest";
import {
  EditorSelection,
  EditorState,
  type Transaction,
} from "@codemirror/state";
import { undo, redo } from "@codemirror/commands";
import { createSourceEditorState } from "./source-editor.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { getHeadingLevelAvailability } from "./heading-format.js";

const commands = ["promoteHeading", "demoteHeading"] as const;
function apply(
  text: string,
  command: (typeof commands)[number],
  from = 0,
  to = text.length,
) {
  const start = createSourceEditorState({ text }).update({
    selection: EditorSelection.single(from, to),
  }).state;
  const transaction = start.update(
    createMarkdownFormattingTransaction(start, command),
  );
  return { start, transaction, next: transaction.state };
}
function roundtrip(start: EditorState, next: EditorState) {
  let state = next;
  const target = {
    get state() {
      return state;
    },
    dispatch(t: Transaction) {
      state = t.state;
    },
  };
  expect(undo(target)).toBe(true);
  expect(state.doc.eq(start.doc)).toBe(true);
  expect(state.selection.eq(start.selection)).toBe(true);
  expect(redo(target)).toBe(true);
  expect(state.doc.eq(next.doc)).toBe(true);
  expect(state.selection.eq(next.selection)).toBe(true);
}
for (const command of commands) {
  for (let level = 1; level <= 6; level++)
    it(`${command} moves H${level} by one and retains endpoints`, () => {
      const text = "#".repeat(level) + " 中文🙂 ###  \n\n正文\n";
      const expectedLevel = Math.max(
        1,
        Math.min(6, level + (command === "promoteHeading" ? -1 : 1)),
      );
      const { start, transaction, next } = apply(text, command);
      expect(next.doc.toString()).toBe(
        "#".repeat(expectedLevel) + " 中文🙂 ###  \n\n正文\n",
      );
      expect(transaction.docChanged).toBe(expectedLevel !== level);
      if (transaction.docChanged) roundtrip(start, next);
      else expect(next.selection.eq(start.selection)).toBe(true);
    });
  it.each([
    "正文🙂\n\n尾段\n",
    "",
    "- [x] 正文\n",
    "```md\n## 字面\n```\n",
    "    ## 字面",
    "$$\n## 字面\n$$",
    "---\ntitle: 标题\n---\n",
    "| H |\n| --- |\n| ## cell |",
    "<div>\n## 字面\n</div>",
    "[toc]",
    "[^a]: ## 注释",
  ])(`${command} preserves non-heading %j`, (text) => {
    const { start, transaction, next } = apply(text, command);
    expect(transaction.docChanged).toBe(false);
    expect(next.doc.eq(start.doc)).toBe(true);
    expect(next.selection.eq(start.selection)).toBe(true);
  });
  it.each(["> ", "- ", "> 1. "])(
    `${command} preserves nested container %j and prose`,
    (prefix) => {
      const text = prefix + "### 中文🙂\n\n" + prefix + "正文\n\n尾段\n";
      const expected = text.replace(
        "### 中文",
        command === "promoteHeading" ? "## 中文" : "#### 中文",
      );
      const { start, next } = apply(text, command, text.length, 0);
      expect(next.doc.toString()).toBe(expected);
      expect(next.selection.main.anchor).toBeGreaterThan(
        next.selection.main.head,
      );
      roundtrip(start, next);
    },
  );
  it(`${command} changes each mixed heading independently and skips protected structures`, () => {
    const text =
      "# A\n\n正文\n\n### B\n\n###### C\n\n- [ ] 保留\n\n```md\n## 字面\n```\n\n$$\n## 字面\n$$\n";
    const expected =
      command === "promoteHeading"
        ? text.replace("### B", "## B").replace("###### C", "##### C")
        : text.replace("# A", "## A").replace("### B", "#### B");
    const { start, next } = apply(text, command);
    expect(next.doc.toString()).toBe(expected);
    roundtrip(start, next);
  });
  it(`${command} is a no-op in a read-only state`, () => {
    const state = createSourceEditorState({
      text: "### 中文🙂",
      readOnly: true,
    });
    const t = state.update(createMarkdownFormattingTransaction(state, command));
    expect(t.docChanged).toBe(false);
    expect(t.state.selection.eq(state.selection)).toBe(true);
  });
}
it.each([
  ["promoteHeading", "> 前行  \n> 后行\n> ---", "> 前行  \n> 后行\n> ==="],
  ["demoteHeading", "> 前行  \n> 后行\n> ---", "> ### 前行<br>后行"],
  ["demoteHeading", "前行\n后行\n===", "前行\n后行\n---"],
  ["promoteHeading", "> ##\t中文🙂 ###", "> # 中文🙂 ###"],
  ["demoteHeading", "> ##\t中文🙂 ###", "> ### 中文🙂 ###"],
] as const)(
  "%s preserves complete parsed Setext and tab ATX %j",
  (command, text, expected) => {
    const { start, next } = apply(text, command);
    expect(next.doc.toString()).toBe(expected);
    roundtrip(start, next);
  },
);
it("deduplicates heading targets and retains mixed range direction and main selection", () => {
  const text = "> ### ABCD\n\n## EFGH\n\n尾段";
  const start = createSourceEditorState({ text }).update({
    selection: EditorSelection.create(
      [
        EditorSelection.cursor(text.indexOf("AB")),
        EditorSelection.cursor(text.indexOf("CD")),
        EditorSelection.range(text.indexOf("GH") + 2, text.indexOf("EF")),
      ],
      2,
    ),
  }).state;
  const next = start.update(
    createMarkdownFormattingTransaction(start, "promoteHeading"),
  ).state;
  expect(next.doc.toString()).toBe("> ## ABCD\n\n# EFGH\n\n尾段");
  expect(next.selection.ranges).toHaveLength(3);
  expect(next.selection.mainIndex).toBe(2);
  expect(next.selection.main.anchor).toBeGreaterThan(next.selection.main.head);
  expect(next.sliceDoc(next.selection.main.from, next.selection.main.to)).toBe(
    "EFGH",
  );
  roundtrip(start, next);
});
it("excludes the heading at the following line-start endpoint", () => {
  const text = "### ABC\n## DEF";
  expect(
    apply(
      text,
      "promoteHeading",
      0,
      text.indexOf("## DEF"),
    ).next.doc.toString(),
  ).toBe("## ABC\n## DEF");
});
it("consecutive relative changes each create one separate undo step", () => {
  const start = createSourceEditorState({ text: "#### 中文🙂" });
  const first = start.update(
    createMarkdownFormattingTransaction(start, "promoteHeading"),
  ).state;
  const second = first.update(
    createMarkdownFormattingTransaction(first, "promoteHeading"),
  ).state;
  expect(first.doc.toString()).toBe("### 中文🙂");
  expect(second.doc.toString()).toBe("## 中文🙂");
  roundtrip(first, second);
});

it.each([
  ["# H1", false, true],
  ["## H2", true, true],
  ["###### H6", true, false],
  ["> ##\t标题🙂", true, true],
  ["标题\n---", true, true],
  ["正文", false, false],
  ["- A\n- B", false, false],
  ["- [ ] 任务", false, false],
  ["```md\n## 字面\n```", false, false],
  ["$$\n## 字面\n$$", false, false],
  ["---\n## 注释\ntitle: 标题\n---\n", false, false],
  ["# A\n\n正文\n\n###### B", true, true],
] as const)(
  "derives availability from the actual parsed target %j",
  (text, promote, demote) => {
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.single(0, text.length),
    }).state;
    expect(getHeadingLevelAvailability(state)).toEqual({ promote, demote });
  },
);
it("availability retains range endpoints and readonly constraints", () => {
  const text = "# A\n## B";
  const state = createSourceEditorState({ text }).update({
    selection: EditorSelection.single(0, 4),
  }).state;
  expect(getHeadingLevelAvailability(state)).toEqual({
    promote: false,
    demote: true,
  });
  expect(
    getHeadingLevelAvailability(
      createSourceEditorState({ text, readOnly: true }),
    ),
  ).toEqual({ promote: false, demote: false });
});
it("availability bounds long lines and selections without copying their full text", () => {
  for (const text of [
    "x".repeat(1_048_576),
    Array.from({ length: 514 }, () => "正文").join("\n"),
  ]) {
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.single(0, text.length),
    }).state;
    const ownMethod = Object.getOwnPropertyDescriptor(state.doc, "toString");
    Object.defineProperty(state.doc, "toString", {
      value: () => {
        throw new Error("Unbounded source copy");
      },
      configurable: true,
    });
    try {
      expect(getHeadingLevelAvailability(state)).toEqual({
        promote: true,
        demote: true,
      });
    } finally {
      if (ownMethod) Object.defineProperty(state.doc, "toString", ownMethod);
      else Reflect.deleteProperty(state.doc, "toString");
    }
  }
});
