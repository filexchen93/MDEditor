import { ensureSyntaxTree } from "@codemirror/language";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { redo, undo } from "@codemirror/commands";
import { StateEffect, type EditorState } from "@codemirror/state";
import * as markdown from "@mdeditor/markdown";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  editingMarkdownProfile,
  protectedMathRanges,
} from "./editing-context.js";

afterEach(() => vi.restoreAllMocks());

function complete(state: EditorState) {
  const tree = ensureSyntaxTree(state, state.doc.length, Infinity);
  expect(tree?.length).toBe(state.doc.length);
  return tree!;
}
function fresh(text: string) {
  return createSourceEditorState({ text, mode: "source" });
}
const text =
  "Alpha **bold** and `code` $z$ text\n\n" +
  "$$\n" +
  "x".repeat(33000) +
  "\n\nTARGET\n$$\n\n" +
  "$$\ny + z\n$$\n\n".repeat(500) +
  "Outside end";

function expectOracle(state: EditorState) {
  const source = state.doc.toString(),
    oracle = fresh(source);
  const tree = complete(state),
    oracleTree = complete(oracle);
  for (const at of [
    2,
    source.indexOf("TARGET"),
    source.lastIndexOf("y + z"),
    source.length,
  ])
    expect(protectedMathRanges(state, at, at, tree)).toEqual(
      protectedMathRanges(oracle, at, at, oracleTree),
    );
}

describe("complete root math ranges survive edits that keep block boundaries", () => {
  it("maps formulas after ordinary Unicode edits without collecting the whole source again", () => {
    const scan = vi.spyOn(markdown, "collectMarkdownExtensionRanges");
    let state = fresh(text);
    protectedMathRanges(state, 2, 2, complete(state));
    for (const insert of ["中🙂", "x", "é", "word "]) {
      scan.mockClear();
      state = state.update({ changes: { from: 2, insert } }).state;
      protectedMathRanges(state, 2, 2, complete(state));
      expect(
        scan.mock.calls.some(([source]) => source === state.doc.toString()),
      ).toBe(false);
      expectOracle(state);
    }
  });

  it("maps separated edits before, inside and after formulas without a full scan", () => {
    const scan = vi.spyOn(markdown, "collectMarkdownExtensionRanges");
    const state = fresh(text);
    protectedMathRanges(state, 2, 2, complete(state));
    scan.mockClear();
    const at = text.indexOf("TARGET");
    const after = state.update({
      changes: [
        { from: 1, to: 3, insert: "BC🙂" },
        { from: at + 2, insert: "中" },
        { from: text.length - 2, to: text.length, insert: "d" },
      ],
    }).state;
    protectedMathRanges(after, 2, 2, complete(after));
    expect(
      scan.mock.calls.some(([source]) => source === after.doc.toString()),
    ).toBe(false);
    expectOracle(after);
  });

  it("keeps the closing-line boundary outside following ordinary text", () => {
    const state = fresh("$$\nx\n$$\nAfter");
    protectedMathRanges(state, 3, 3, complete(state));
    const at = state.doc.toString().indexOf("After");
    const after = state.update({ changes: { from: at, insert: "New " } }).state;
    const tree = complete(after),
      oracle = fresh(after.doc.toString());
    for (let position = at - 1; position <= at + 5; position++)
      expect(protectedMathRanges(after, position, position, tree)).toEqual(
        protectedMathRanges(oracle, position, position, complete(oracle)),
      );
  });
});

it("preserves formula coordinates through repeated insert, undo and redo", () => {
  let state = fresh(text);
  protectedMathRanges(state, 2, 2, complete(state));
  for (let index = 0; index < 12; index++) {
    const before = state.doc.toString();
    state = state.update({
      changes: { from: 2, insert: index % 2 ? "🙂" : "文" },
    }).state;
    expectOracle(state);
    expect(
      undo({
        state,
        dispatch: (tr) => {
          state = tr.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(before);
    expectOracle(state);
    expect(
      redo({
        state,
        dispatch: (tr) => {
          state = tr.state;
        },
      }),
    ).toBe(true);
    expectOracle(state);
  }
});

describe("structural edits invalidate the reusable root math index", () => {
  for (const direction of ["grow", "shrink"])
    it(`rechecks AST ownership when front matter crosses its parser budget: ${direction}`, () => {
      const source =
        "---\nAlpha " +
        "a".repeat(direction === "grow" ? 65515 : 65517) +
        "\n<div>\n...\n$$\nx\n$$\n";
      const state = fresh(source),
        at = source.indexOf("$$") + 3;
      protectedMathRanges(state, at, at, complete(state));
      const after = state.update({
        changes:
          direction === "grow"
            ? { from: 8, insert: "xx" }
            : { from: 8, to: 10 },
      }).state;
      const nextAt = after.doc.toString().indexOf("$$") + 3,
        oracle = fresh(after.doc.toString());
      expect(
        protectedMathRanges(after, nextAt, nextAt, complete(after)),
      ).toEqual(protectedMathRanges(oracle, nextAt, nextAt, complete(oracle)));
    });

  it("checks ownership in the supplied tree even when the document is unchanged", () => {
    const source = "---\nAlpha\n<div>\n...\n$$\nx\n$$\n",
      state = fresh(source),
      at = source.indexOf("$$") + 3;
    expect(protectedMathRanges(state, at, at, complete(state))).not.toEqual([]);
    const withoutHeader = markdownLanguage.parser.parse(source),
      oracle = fresh(source);
    const expected = protectedMathRanges(oracle, at, at, withoutHeader);
    expect(expected).toEqual([]);
    expect(protectedMathRanges(state, at, at, withoutHeader)).toEqual(expected);
  });

  for (const body of ["z", "code"])
    it(`invalidates edits that join delimiter runs around ${body}`, () => {
      const scan = vi.spyOn(markdown, "collectMarkdownExtensionRanges");
      const state = fresh(text);
      protectedMathRanges(state, 2, 2, complete(state));
      const at = text.indexOf(body === "z" ? "$z$" : "`code`") + 1;
      scan.mockClear();
      const after = state.update({
        changes: { from: at, to: at + body.length },
      }).state;
      protectedMathRanges(after, 2, 2, complete(after));
      expect(
        scan.mock.calls.some(([source]) => source === after.doc.toString()),
      ).toBe(true);
      expectOracle(after);
    });

  it("rechecks a removed and restored closing delimiter", () => {
    let state = fresh(text);
    protectedMathRanges(state, 2, 2, complete(state));
    const closing = text.indexOf("TARGET") + "TARGET\n".length;
    state = state.update({ changes: { from: closing, to: closing + 2 } }).state;
    expectOracle(state);
    state = state.update({ changes: { from: closing, insert: "$$" } }).state;
    expectOracle(state);
  });

  it("recognizes formulas newly inserted into a document without block candidates", () => {
    const state = fresh("Alpha plain\n\nOutside end");
    protectedMathRanges(state, 2, 2, complete(state));
    const after = state.update({
      changes: { from: 13, insert: "$$\nx\n\nTARGET\n$$\n\n" },
    }).state;
    const at = after.doc.toString().indexOf("TARGET"),
      oracle = fresh(after.doc.toString());
    expect(protectedMathRanges(after, at, at, complete(after))).toEqual(
      protectedMathRanges(oracle, at, at, complete(oracle)),
    );
    expect(protectedMathRanges(after, at, at, complete(after))).not.toEqual([]);
  });
  for (const insert of ["$", "`", "~", "<", ">", "\\", "\n", "\r\n"])
    it(`rescans changes containing ${JSON.stringify(insert)}`, () => {
      const scan = vi.spyOn(markdown, "collectMarkdownExtensionRanges");
      const state = fresh(text);
      protectedMathRanges(state, 2, 2, complete(state));
      scan.mockClear();
      const after = state.update({ changes: { from: 2, insert } }).state;
      protectedMathRanges(after, 2, 2, complete(after));
      expect(
        scan.mock.calls.some(([source]) => source === after.doc.toString()),
      ).toBe(true);
      expectOracle(after);
    });

  for (const before of [
    "Alpha",
    "    Alpha",
    "foo </div>",
    "- Alpha",
    "> Alpha",
  ])
    it(`keeps empty lines, indentation, HTML and containers correct for ${before}`, () => {
      const source = before + "\n\n$$\nx\n$$\n\nOutside end";
      const state = fresh(source);
      protectedMathRanges(state, 0, 0, complete(state));
      const after = state.update({
        changes: { from: 0, to: before.length, insert: " " },
      }).state;
      const oracle = fresh(after.doc.toString());
      const at = after.doc.toString().indexOf("x");
      expect(protectedMathRanges(after, at, at, complete(after))).toEqual(
        protectedMathRanges(oracle, at, at, complete(oracle)),
      );
    });

  it("does not reuse an index after reconfiguring the Markdown profile", () => {
    const state = fresh(text);
    protectedMathRanges(state, 2, 2, complete(state));
    const profile = markdown.createMarkdownProfile({
      inlineMath: false,
      blockMath: false,
    });
    const disabled = state.update({
      effects: StateEffect.appendConfig.of(editingMarkdownProfile.of(profile)),
    }).state;
    const at = text.indexOf("TARGET");
    expect(protectedMathRanges(disabled, at, at, complete(disabled))).toEqual(
      [],
    );
  });
});
