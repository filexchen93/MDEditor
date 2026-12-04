import { isolateHistory, redo, undo } from "@codemirror/commands";
import { EditorSelection, Text, Transaction } from "@codemirror/state";
import { expect, it } from "vitest";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import {
  createSourceEditorState,
  createMarkdownAutoPairTransaction,
} from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { createSelectionEditTransaction } from "./block-editing.js";
import { protectedMathRanges } from "./editing-context.js";
import {
  isLiteralBlockCaret,
  isLiteralBlockRange,
} from "./structural-selection.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";

const containers = [
  ["", ""],
  ["> ", "> "],
  ["> > ", "> > "],
  ["- ", "  "],
  ["- > ", "  > "],
  ["> 7. ", ">    "],
  ["> - [x] ", ">   "],
  [">\t- ", ">      "],
  ["  - ", "    "],
  ["  > ", "> "],
] as const;
const bodies = ["ABCD\n\n# EFGH", "ABCD\n\n- EFGH", "ABCD\n\n    EFGH"];
for (const [prefix, continuation] of containers)
  for (const body of bodies) {
    const text =
      `${prefix}$$\n` +
      body
        .split("\n")
        .map((line) => continuation + line)
        .join("\n") +
      `\n${continuation}$$\n\nEnd`;
    it(`multipart math ${prefix} protects literal body ${body}`, () => {
      const state = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.range(
          text.indexOf("CD"),
          text.indexOf("GH"),
        ),
      }).state;
      expect(isLiteralBlockRange(state, state.selection.main)).toBe(true);
      expect(isLiteralBlockCaret(state, text.indexOf("CD"))).toBe(true);
      expect(isLiteralBlockCaret(state, text.indexOf("GH"))).toBe(true);
      const ranges = protectedMathRanges(
        state,
        state.selection.main.from,
        state.selection.main.to,
      );
      expect(
        ranges.some(
          (range) =>
            range.from <= text.indexOf("CD") && range.to >= text.indexOf("GH"),
        ),
      ).toBe(true);
      const formatted = state.update(
        createMarkdownFormattingTransaction(state, "bold"),
      ).state;
      expect(formatted.doc.toString()).toBe(text);
      const previews = collectProgressiveDecorations(state).filter(
        (spec) => spec.kind === "complex-block",
      );
      expect(previews).toHaveLength(1);
      expect(previews[0]!.complex?.source).toBe(body);
      expect(previews[0]!.editableFrom).toBe(text.indexOf("ABCD"));
    });
    for (const kind of [
      "delete",
      "line",
      "paragraph",
      "type",
      "paste",
    ] as const)
      it(`multipart math ${prefix} ${kind} keeps delimiters and one undo for ${body}`, () => {
        for (const reverse of [false, true]) {
          const state = createSourceEditorState({
            text,
            mode: "hybrid",
          }).update({
            selection: EditorSelection.range(
              text.indexOf(reverse ? "GH" : "CD"),
              text.indexOf(reverse ? "CD" : "GH"),
            ),
          }).state;
          const spec =
            kind === "type" || kind === "paste"
              ? createSelectionInputTransaction(
                  state,
                  [Text.of(["X", "Y"])],
                  kind,
                )
              : createSelectionEditTransaction(state, kind);
          expect(spec).not.toBeNull();
          let next = state.update(spec!).state;
          const value =
            kind === "delete"
              ? ""
              : kind === "type" || kind === "paste"
                ? "X\n" + continuation + "Y"
                : "\n" + continuation;
          const expected =
            text.slice(0, text.indexOf("CD")) +
            value +
            text.slice(text.indexOf("GH"));
          expect(next.doc.toString()).toBe(expected);
          expect(
            undo({
              state: next,
              dispatch(tx) {
                next = tx.state;
              },
            }),
          ).toBe(true);
          expect(next.doc.toString()).toBe(text);
          expect(next.selection.eq(state.selection)).toBe(true);
        }
      });
    it(`multipart math ${prefix} marker input stays literal across ${body}`, () => {
      const state = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.range(
          text.indexOf("CD"),
          text.indexOf("GH"),
        ),
      }).state;
      const tx = createMarkdownAutoPairTransaction(state, "*");
      expect(tx).not.toBeNull();
      expect(tx!.state.doc.toString()).toBe(
        text.slice(0, text.indexOf("CD")) +
          "*" +
          text.slice(text.indexOf("GH")),
      );
    });
  }

function parsed(state: ReturnType<typeof createSourceEditorState>) {
  const tree =
    ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state);
  const names: string[] = [];
  tree.iterate({
    enter(node) {
      names.push(node.name);
    },
  });
  return names.join(",");
}

it("does not copy task markup into a new line inside an existing single-line formula", () => {
  const text = "> - [x] $$ABCD$$";
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.cursor(text.indexOf("CD")),
  }).state;
  const spec = createSelectionInputTransaction(
    state,
    [Text.of(["X", "Y"])],
    "type",
  );
  expect(spec).not.toBeNull();
  expect(state.update(spec!).state.doc.toString()).toBe(
    "> - [x] $$\n>   ABX\n>   YCD\n>   $$",
  );
});

it.each([
  "\\$$\nAB\n\n# CD\n$$",
  "`$$`\nAB\n\n# CD\n$$",
  "```md\n$$\nAB\n\n# CD\n$$\n```",
  "    $$\n    AB\n\n    # CD\n    $$",
  "$$\nAB\n\n# CD",
  "> $$\n> AB\n\n# CD\n$$",
  "- $$\n  AB\n\n# CD\n$$",
  "- $$\n  AB\n\n- CD\n  $$",
  "> $$\n> AB\n    CD\n> $$",
  ">\t- $$\n>   AB\n>   $$",
])(
  "does not create a math block for an incomplete/code/escaped fence: %s",
  (text) => {
    const state = createSourceEditorState({ text });
    expect(parsed(state)).not.toContain("MathMark");
  },
);

it("leaves headings editable when block math is disabled", () => {
  const text = "$$\nAB\n\n# CD\n$$";
  const state = createSourceEditorState({
    text,
    markdownProfile: createMarkdownProfile({
      blockMath: false,
      inlineMath: false,
    }),
  });
  expect(parsed(state)).toContain("ATXHeading1");
  expect(parsed(state)).not.toContain("MathMark");
  expect(protectedMathRanges(state, 0, text.length)).toEqual([]);
});

it("keeps task identity but treats every Markdown-shaped body line literally", () => {
  const body =
    "[AB](guide.md)\n\n# heading\n- list\n> literal quote\n| a | b |\n|---|---|\n```js\nconst x = 1;\n```\n结束";
  const text =
    "> - [X] $$\n" +
    body
      .split("\n")
      .map((line) => ">   " + line)
      .join("\n") +
    "\n>   $$\n\nEnd";
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.cursor(text.indexOf("heading")),
  }).state;
  const tree = parsed(state);
  expect(tree).toContain("Task,TaskMarker,MathMark");
  for (const name of ["ATXHeading1", "Table", "FencedCode", "Link,"])
    expect(tree).not.toContain(name);
  expect(getMarkdownFormattingContext(state).active).toMatchObject({
    taskList: true,
    heading1: false,
    bulletList: false,
  });
  const previews = collectProgressiveDecorations(state).filter(
    (spec) => spec.kind === "complex-block",
  );
  expect(previews).toHaveLength(1);
  expect(previews[0]!.complex?.source).toBe(body);
});

it.each([
  ["> > $$\n>> AB\n>>\n>> # CD\n>> $$", "AB\n\n# CD"],
  ["- - $$\n    AB\n\n    # CD\n    $$", "AB\n\n# CD"],
  ["- $$\n  AB\n\n  # CD\n  $$", "AB\n\n# CD"],
  ["> $$\n  > AB\n  >\n  > # CD\n  > $$", "AB\n\n# CD"],
  ["before\n$$\nAB\n\n# CD\n$$\nafter", "AB\n\n# CD"],
  ["  > $$\n> AB\n>\n> # CD\n> $$", "AB\n\n# CD"],
  ["> $$\n> AB\n    >\n    > # CD\n> $$", "AB\n\n# CD"],
  [">\t- $$\n>      AB\n>\n>      # CD\n>      $$", "AB\n\n# CD"],
])("recognizes valid container continuation variations: %s", (text, body) => {
  const state = createSourceEditorState({ text, mode: "hybrid" });
  expect(parsed(state)).toContain("MathMark");
  const previews = collectProgressiveDecorations(state).filter(
    (spec) => spec.kind === "complex-block",
  );
  expect(previews).toHaveLength(1);
  expect(previews[0]!.complex?.source).toBe(body);
});

it("does not scan past the bounded math body", () => {
  const text = "$$\n" + "x".repeat(32768) + "\n\n# outside\n$$";
  const state = createSourceEditorState({ text });
  expect(parsed(state)).not.toContain("MathMark");
  expect(parsed(state)).toContain("ATXHeading1");
});

it.each(containers)(
  "reparses a distant closing fence on input and undo in %s",
  (opening, continuation) => {
    const prefix = "ordinary paragraph\n\n".repeat(100);
    const body =
      opening +
      "$$\n" +
      ("AB\n\n# CD\n\n" + "ordinary body\n\n".repeat(80))
        .split("\n")
        .slice(0, -1)
        .map((line) => continuation + line)
        .join("\n") +
      "\n";
    let state = createSourceEditorState({ text: prefix + body });
    expect(parsed(state)).not.toContain("MathMark");
    state = state.update({
      changes: { from: state.doc.length, insert: continuation + "$$\n\nEnd" },
      annotations: [
        Transaction.userEvent.of("input"),
        isolateHistory.of("full"),
      ],
    }).state;
    const complete = state.doc.toString();
    expect(parsed(state)).toContain("MathMark");
    expect(isLiteralBlockCaret(state, state.doc.toString().indexOf("CD"))).toBe(
      true,
    );
    const closing = state.doc.toString().lastIndexOf("$$");
    state = state.update({
      changes: { from: closing, to: closing + 2, insert: "x" },
      annotations: [
        Transaction.userEvent.of("input"),
        isolateHistory.of("full"),
      ],
    }).state;
    expect(parsed(state)).not.toContain("MathMark");
    expect(parsed(state)).toContain("ATXHeading1");
    expect(
      undo({
        state,
        dispatch(tx) {
          state = tx.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(complete);
    expect(parsed(state)).toContain("MathMark");
    expect(
      undo({
        state,
        dispatch(tx) {
          state = tx.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(prefix + body);
    expect(parsed(state)).not.toContain("MathMark");
    expect(
      redo({
        state,
        dispatch(tx) {
          state = tx.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(complete);
    expect(parsed(state)).toContain("MathMark");
  },
);
