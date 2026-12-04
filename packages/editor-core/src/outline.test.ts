import { describe, expect, it } from "vitest";
import { redo, undo } from "@codemirror/commands";
import { ChangeSet, Text, Transaction } from "@codemirror/state";
import { prepareSectionMove } from "./block-move.js";

import {
  adjacentOutlineItem,
  deriveOutlineSectionMoves,
  deriveOutlineView,
  expandOutlineAncestors,
  mapOutlineFolds,
  outlineFoldsFor,
  outlineItemAt,
  outlineSectionRange,
  outlineSectionTargets,
  resolveOutlineFolds,
  type OutlineSourceItem,
} from "./outline.js";
import { createSourceEditorState, type OutlineItem } from "./source-editor.js";

const outline: readonly OutlineItem[] = [
  { level: 1, text: "Overview", from: 0 },
  { level: 2, text: "Details", from: 10 },
  { level: 3, text: "Nested result", from: 20 },
  { level: 2, text: "Appendix", from: 30 },
  { level: 1, text: "Result summary", from: 40 },
];

it("offers chapter moves only between document headings with the same parent and level", () => {
  const headings = [
    ...outline.map((item) => ({ ...item, documentHeading: true })),
    { level: 2, text: "Quoted title", from: 45, documentHeading: false },
    { level: 2, text: "New parent", from: 50, documentHeading: true },
  ];
  expect([...deriveOutlineSectionMoves(headings)]).toEqual([
    [10, { up: false, down: true }],
    [30, { up: true, down: false }],
    [0, { up: false, down: true }],
    [40, { up: true, down: false }],
  ]);
});

it("offers all same-level siblings, including duplicate titles, and excludes no-op placements", () => {
  const headings = [
    { level: 1, text: "Parent", from: 0, documentHeading: true },
    { level: 2, text: "Section", from: 2, documentHeading: true },
    { level: 3, text: "Child", from: 4, documentHeading: true },
    { level: 2, text: "Section", from: 6, documentHeading: true },
    { level: 2, text: "Last", from: 8, documentHeading: true },
    { level: 2, text: "Quote", from: 10, documentHeading: false },
    { level: 1, text: "Another Parent", from: 12, documentHeading: true },
    { level: 2, text: "Out of scope", from: 14, documentHeading: true },
  ];
  const doc = Text.of(Array.from({ length: 8 }, () => "x"));
  expect(outlineSectionTargets(headings, doc, 2)).toEqual([
    { from: 6, text: "Section", line: 4, before: false, after: true },
    { from: 8, text: "Last", line: 5, before: true, after: true },
  ]);
  expect(outlineSectionTargets(headings, doc, 8)).toEqual([
    { from: 2, text: "Section", line: 2, before: true, after: true },
    { from: 6, text: "Section", line: 4, before: true, after: false },
  ]);
  expect(outlineSectionTargets(headings, doc, 10)).toEqual([]);
});

function sourceHeading(
  text: string,
  sourceFrom = 0,
  markerLength = 2,
  sourceSuffix = "",
): OutlineSourceItem {
  return {
    level: 1,
    text,
    from: sourceFrom + markerLength,
    sourceFrom,
    sourceTo: sourceFrom + markerLength + text.length + sourceSuffix.length,
  };
}

it("selects whole root chapters and excludes the next heading and preface", () => {
  const text =
    "前言\n\n # 首章\n\n正文\n\n> ## 引用题\n\n## 子章\n\n子章正文\n\n# 尾章\n\n末尾\n";
  const doc = Text.of(text.split("\n"));
  const heading = (
    name: string,
    level: number,
    marker: string,
    documentHeading = true,
  ) => ({
    ...sourceHeading(name, text.indexOf(marker + name), marker.length),
    level,
    documentHeading,
  });
  const items = [
    heading("首章", 1, "# "),
    heading("引用题", 2, "## ", false),
    heading("子章", 2, "## "),
    heading("尾章", 1, "# "),
  ];
  const first = { from: text.indexOf(" # 首章"), to: text.indexOf("# 尾章") };
  expect(outlineSectionRange(items, doc, 0)).toBeNull();
  expect(outlineSectionRange(items, doc, items[1]!.from)).toEqual(first);
  expect(outlineSectionRange(items, doc, items[1]!.from, true)).toBeNull();
  expect(outlineSectionRange(items, doc, items[0]!.from, true)).toEqual(first);
  expect(outlineSectionRange(items, doc, text.indexOf("子章正文"))).toEqual({
    from: text.indexOf("## 子章"),
    to: text.indexOf("# 尾章"),
  });
  expect(outlineSectionRange(items, doc, doc.length)).toEqual({
    from: text.indexOf("# 尾章"),
    to: doc.length,
  });
});

describe("mapped outline folds", () => {
  it("maps the live folds through a section move, undo and redo after an unrelated edit", () => {
    const introduction = "前言\n\n";
    const first = "# 第一章\n\n## 第一节\n\n正文一";
    const second = "# 第二章\n\n## 第二节\n\n正文二";
    let state = createSourceEditorState({
      text: introduction + first + "\n\n" + second,
    });
    const items = () =>
      ["第一章", "第二章"]
        .map((name) =>
          sourceHeading(name, state.doc.toString().indexOf("# " + name)),
        )
        .sort((a, b) => a.from - b.from);
    let folds = outlineFoldsFor(items(), new Set([items()[0]!.from]));
    const folded = () =>
      items()
        .filter(({ from }) => resolveOutlineFolds(items(), folds).has(from))
        .map(({ text }) => text);
    const apply = (transaction: Transaction) => {
      folds = mapOutlineFolds(folds, transaction);
      state = transaction.state;
    };
    const move = prepareSectionMove(state, 1, introduction.length);
    if (move.status !== "ready") throw new Error("Missing section movement");
    apply(state.update(move.transaction));
    expect(folded()).toEqual(["第一章"]);
    apply(
      state.update({
        changes: { from: 0, insert: "增加文字\n\n" },
        annotations: Transaction.addToHistory.of(false),
      }),
    );
    expect(folded()).toEqual(["第一章"]);
    // Toggle the live outline after the move. Undo must move this fold too.
    folds = outlineFoldsFor(items(), new Set([items()[0]!.from]));
    expect(folded()).toEqual(["第二章"]);
    expect(undo({ state, dispatch: apply })).toBe(true);
    expect(state.doc.toString()).toBe(
      "增加文字\n\n" + introduction + first + "\n\n" + second,
    );
    expect(folded()).toEqual(["第二章"]);
    expect(redo({ state, dispatch: apply })).toBe(true);
    expect(state.doc.toString()).toBe(
      "增加文字\n\n" + introduction + second + "\n\n" + first,
    );
    expect(folded()).toEqual(["第二章"]);
  });

  it("tracks the same occurrence across inserts before it and their undo", () => {
    const heading = sourceHeading("同名");
    const doc = Text.of(["# 同名", "", "内容"]);
    const folds = outlineFoldsFor([heading], new Set([heading.from]));
    const insertion = ChangeSet.of(
      { from: 0, insert: "# 同名\n\n" },
      doc.length,
    );
    const after = [heading, sourceHeading("同名", 6)];
    const mapped = folds.map(insertion);
    expect(resolveOutlineFolds(after, mapped)).toEqual(new Set([8]));
    expect(
      resolveOutlineFolds([heading], mapped.map(insertion.invert(doc))),
    ).toEqual(new Set([2]));
  });

  it("drops a fully deleted heading without folding the one that moves into the same position", () => {
    const first = sourceHeading("相同");
    const second = sourceHeading("相同", 6);
    const doc = Text.of(["# 相同", "", "# 相同"]);
    const deleteFirst = ChangeSet.of({ from: 0, to: 6 }, doc.length);
    const folds = outlineFoldsFor([first, second], new Set([first.from]));
    expect(resolveOutlineFolds([first], folds.map(deleteFirst))).toEqual(
      new Set(),
    );
  });

  it("preserves renamed ATX and Setext headings while their syntax survives", () => {
    for (const [prefix, suffix] of [
      ["# ", ""],
      ["", "\n===="],
    ]) {
      const before = sourceHeading("旧名", 0, prefix!.length, suffix);
      const after = sourceHeading("新的标题", 0, prefix!.length, suffix);
      const change = ChangeSet.of(
        {
          from: before.from,
          to: before.from + before.text.length,
          insert: after.text,
        },
        before.sourceTo,
      );
      const folds = outlineFoldsFor([before], new Set([before.from])).map(
        change,
      );
      expect(resolveOutlineFolds([after], folds)).toEqual(
        new Set([after.from]),
      );
      expect(resolveOutlineFolds([], folds)).toEqual(new Set());
    }
  });
});

describe("outline view", () => {
  it("finds adjacent parsed headings and skips the current heading's complete source lines", () => {
    const doc = Text.of([
      "引言",
      "",
      "> # 重复",
      "段落",
      "",
      "重复",
      "====",
      "",
      "正文",
      "",
    ]);
    const first = sourceHeading("重复", doc.line(3).from + 2);
    const last = sourceHeading("重复", doc.line(6).from, 0, "\n====");
    const items = [first, last];
    expect(adjacentOutlineItem(items, doc, 0, 1)).toBe(first);
    expect(adjacentOutlineItem(items, doc, doc.line(3).from, 1)).toBe(last);
    expect(adjacentOutlineItem(items, doc, doc.line(4).from, -1)).toBe(first);
    expect(adjacentOutlineItem(items, doc, doc.line(7).to, -1)).toBe(first);
    expect(adjacentOutlineItem(items, doc, doc.line(9).from, -1)).toBe(last);
    expect(adjacentOutlineItem(items, doc, doc.line(3).to, -1)).toBeNull();
    expect(adjacentOutlineItem(items, doc, doc.length, 1)).toBeNull();
  });
  it("annotates parents and hides descendants of collapsed headings", () => {
    expect(deriveOutlineView(outline, "", new Set([0]))).toEqual([
      { ...outline[0], hasChildren: true },
      { ...outline[4], hasChildren: false },
    ]);
    expect(deriveOutlineView(outline, "", new Set([10]))).toEqual([
      { ...outline[0], hasChildren: true },
      { ...outline[1], hasChildren: true },
      { ...outline[3], hasChildren: false },
      { ...outline[4], hasChildren: false },
    ]);
  });

  it("filters case-insensitively and reveals matches in collapsed branches", () => {
    expect(deriveOutlineView(outline, " RESULT ", new Set([0]))).toEqual([
      { ...outline[2], hasChildren: false },
      { ...outline[4], hasChildren: false },
    ]);
  });

  it("locates by the start of the heading line and distinguishes repeated titles", () => {
    const doc = Text.of([
      "preamble",
      "",
      "# Same",
      "body",
      "",
      "> ## Same",
      "> body",
    ]);
    const items = [
      { text: "Same", level: 1, from: doc.line(3).from + 2 },
      { text: "Same", level: 2, from: doc.line(6).from + 5 },
    ];
    expect(outlineItemAt(items, doc, 0)).toBeNull();
    expect(outlineItemAt(items, doc, doc.line(3).from)).toBe(items[0]);
    expect(outlineItemAt(items, doc, doc.line(4).to)).toBe(items[0]);
    expect(outlineItemAt(items, doc, doc.line(6).from)).toBe(items[1]);
    expect(outlineItemAt(items, doc, doc.length)).toBe(items[1]);
  });

  it("opens only the target's ancestors and keeps the target's own collapse", () => {
    const collapsed = new Set([0, 10, 20, 30, 40]);
    expect(expandOutlineAncestors(outline, outline[2]!, collapsed)).toEqual(
      new Set([20, 30, 40]),
    );
    expect(expandOutlineAncestors(outline, outline[3]!, collapsed)).toEqual(
      new Set([10, 20, 30, 40]),
    );
    expect(expandOutlineAncestors(outline, outline[4]!, collapsed)).toBe(
      collapsed,
    );
  });
});
