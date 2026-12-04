import { expect, it } from "vitest";
import {
  TreeFragment,
  NodeProp,
  type Tree,
  type PartialParse,
} from "@lezer/common";
import type { MarkdownParser } from "@lezer/markdown";
import { language } from "@codemirror/language";
import { createSourceEditorState } from "./source-editor.js";
import { createPlainParagraphReuse } from "./plain-paragraph-reuse.js";

const base = createSourceEditorState({ text: "" }).facet(language)!
  .parser as MarkdownParser;
const finish = (parse: PartialParse) => {
  let tree = parse.advance();
  while (tree === null) tree = parse.advance();
  return tree;
};
const data = (tree: Tree) => {
  const rows: unknown[] = [],
    cursor = tree.cursor();
  do {
    rows.push([
      cursor.name,
      cursor.from,
      cursor.to,
      cursor.node.prop(NodeProp.contextHash),
      cursor.node.prop(NodeProp.lookAhead),
    ]);
  } while (cursor.next());
  return rows;
};
const edited = (text: string, at: number, insert: string) => ({
  text: text.slice(0, at) + insert + text.slice(Math.min(text.length, at + 1)),
  change: {
    fromA: at,
    toA: Math.min(text.length, at + 1),
    fromB: at,
    toB: at + insert.length,
  },
});
it("matches full parsing through ordinary and syntax-changing incremental edits", () => {
  const parser = base.configure(createPlainParagraphReuse(32));
  let checked = 0;
  for (const text of [
    "中文🙂 " + "a".repeat(300),
    "a".repeat(300),
    "字".repeat(300),
    "a".repeat(100) + " " + "b".repeat(200),
  ]) {
    const initial = parser.parse(text);
    for (const at of [0, 1, 15, 16, 150, text.length - 1, text.length])
      for (const insert of [
        "b",
        "中",
        "🙂",
        " ",
        "*",
        "\n",
        "\n---",
        "\n===",
        "[x](a.md)",
        "<u>x</u>",
        "[^a]",
        "$x$",
        "| X |",
        "\t",
        "\r",
        "=",
        "-",
        ".",
        ":",
        "&amp;",
        "_",
        "~~",
        "\u2028",
        "\u00a0",
        "",
      ]) {
        const next = edited(text, at, insert),
          fragments = TreeFragment.applyChanges(
            TreeFragment.addTree(initial),
            [next.change],
            0,
          );
        expect(
          data(parser.parse(next.text, fragments)),
          JSON.stringify({ at, insert }),
        ).toEqual(data(base.parse(next.text)));
        checked++;
      }
  }
  expect(checked).toBe(700);
});
it("reparses a deleted prefix that exposes code block indentation", () => {
  const parser = base.configure(createPlainParagraphReuse(32));
  for (const removed of [1, 4, 16]) {
    const text = "x".repeat(removed) + "    " + "a".repeat(300);
    const initial = parser.parse(text);
    const next = text.slice(removed);
    const fragments = TreeFragment.applyChanges(
      TreeFragment.addTree(initial),
      [{ fromA: 0, toA: removed, fromB: 0, toB: 0 }],
      0,
    );
    expect(fragments[0]!.from).toBe(0);
    expect(fragments[0]!.offset).toBe(removed);
    const expected = base.parse(next);
    expect(expected.topNode.firstChild?.name).toBe("CodeBlock");
    expect(data(parser.parse(next, fragments))).toEqual(data(expected));
  }
});
it("skips inner parsing only after certification and falls back on syntax", () => {
  let advances = 0;
  const counted = base.configure({
    wrap(inner) {
      return {
        get parsedPos() {
          return inner.parsedPos;
        },
        get stoppedAt() {
          return inner.stoppedAt;
        },
        stopAt(at) {
          inner.stopAt(at);
        },
        advance() {
          advances++;
          return inner.advance();
        },
      };
    },
  });
  const parser = counted.configure(createPlainParagraphReuse(32)),
    text = "中文🙂 " + "a".repeat(300),
    first = parser.parse(text);
  const next = edited(text, text.length - 1, "b"),
    fragments = TreeFragment.applyChanges(
      TreeFragment.addTree(first),
      [next.change],
      0,
    );
  advances = 0;
  expect(data(parser.parse(next.text, fragments))).toEqual(
    data(base.parse(next.text)),
  );
  expect(advances).toBe(0);
  const syntax = edited(text, text.length - 1, "**bold**");
  advances = 0;
  expect(
    data(
      parser.parse(
        syntax.text,
        TreeFragment.applyChanges(
          TreeFragment.addTree(first),
          [syntax.change],
          0,
        ),
      ),
    ),
  ).toEqual(data(base.parse(syntax.text)));
  expect(advances).toBeGreaterThan(0);
});
it.each([
  "www.a",
  "   abc",
  "**bold**",
  "`code`",
  "Title\n",
  "<u>AB</u>",
  "[^a]",
  "[x](a.md)",
  "# heading\n",
])("does not certify structured or syntax-bearing source %s", (prefix) => {
  let advances = 0;
  const counted = base.configure({
      wrap(inner) {
        return {
          get parsedPos() {
            return inner.parsedPos;
          },
          get stoppedAt() {
            return inner.stoppedAt;
          },
          stopAt(at) {
            inner.stopAt(at);
          },
          advance() {
            advances++;
            return inner.advance();
          },
        };
      },
    }),
    parser = counted.configure(createPlainParagraphReuse(32)),
    text = prefix + "a".repeat(300),
    first = parser.parse(text),
    next = edited(text, text.length, "b");
  advances = 0;
  expect(
    data(
      parser.parse(
        next.text,
        TreeFragment.applyChanges(
          TreeFragment.addTree(first),
          [next.change],
          0,
        ),
      ),
    ),
  ).toEqual(data(base.parse(next.text)));
  expect(advances).toBeGreaterThan(0);
});
it("returns to the normal parser when an incremental parse is stopped early", () => {
  const parser = base.configure(createPlainParagraphReuse(32)),
    text = "a".repeat(300),
    first = parser.parse(text),
    next = edited(text, 290, "b"),
    fragments = TreeFragment.applyChanges(
      TreeFragment.addTree(first),
      [next.change],
      0,
    ),
    actual = parser.startParse(next.text, fragments),
    expected = base.startParse(next.text, fragments);
  actual.stopAt(64);
  expected.stopAt(64);
  const a = finish(actual),
    b = finish(expected);
  expect(data(a)).toEqual(data(b));
  expect(actual.stoppedAt).toBe(expected.stoppedAt);
});
it("uses valid tree metadata across an edit, syntax insertion and undo", () => {
  const parser = base.configure(createPlainParagraphReuse(32));
  let text = "a".repeat(300),
    tree = parser.parse(text);
  for (const insert of ["b", "<u>B</u>", "c", "\n# H", "d"]) {
    const next = edited(text, text.length - 1, insert),
      fragments = TreeFragment.applyChanges(
        TreeFragment.addTree(tree),
        [next.change],
        0,
      );
    tree = parser.parse(next.text, fragments);
    text = next.text;
    expect(data(tree)).toEqual(data(base.parse(text)));
  }
});
it.each([1, 10])("handles a complete %d MiB Unicode paragraph", (mib) => {
  const text = "中文🙂 " + "a".repeat(mib * 1024 * 1024),
    parser = base.configure(createPlainParagraphReuse()),
    first = parser.parse(text),
    next = edited(text, text.length - 1, "b"),
    fragments = TreeFragment.applyChanges(TreeFragment.addTree(first), [
      next.change,
    ]);
  expect(data(parser.parse(next.text, fragments))).toEqual(
    data(base.parse(next.text)),
  );
});
