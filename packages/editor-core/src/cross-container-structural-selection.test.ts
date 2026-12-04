import { undo } from "@codemirror/commands";
import { EditorSelection, Text } from "@codemirror/state";
import { marked } from "marked";
import { expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionEditTransaction } from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";

import { crossContainerScenes as cases } from "../../../tests/fixtures/cross-container-selection.mjs";
for (const [name, body, retained] of cases)
  for (const kind of [
    "delete",
    "type",
    "line",
    "paragraph",
    "multiline",
    "paste",
  ] as const)
    it(`cross-container ${name} ${kind} retains source and one undo`, () => {
      const text = body + "\n\nEnd";
      for (const reverse of [false, true]) {
        const initial = createSourceEditorState({
          text,
          mode: "hybrid",
        }).update({
          selection: EditorSelection.range(
            text.indexOf(reverse ? "GH" : "CD"),
            text.indexOf(reverse ? "CD" : "GH"),
          ),
        }).state;
        const value = kind === "multiline" || kind === "paste" ? "X\nY" : "X";
        const spec =
          kind === "delete" || kind === "line" || kind === "paragraph"
            ? createSelectionEditTransaction(initial, kind)
            : createSelectionInputTransaction(
                initial,
                [Text.of(value.split("\n"))],
                kind === "paste" ? "paste" : "type",
              );
        expect(spec).not.toBeNull();
        let next = initial.update(spec!).state;
        const literal = /\n([> \t]*)ABCD\n/u.exec(body);
        const cell = body.startsWith("|");
        const continuation = body.startsWith("> **") ? "> " : "";
        const paragraph = continuation ? "\n>\n> " : "\n\n";
        let expectedBody = retained;
        if (kind === "type") expectedBody = retained.replace("AB", "ABX");
        else if (kind !== "delete") {
          const breaking = kind === "line" || kind === "paragraph";
          if (literal)
            expectedBody = retained.replace(
              "AB",
              "AB" + (breaking ? "\n" + literal[1] : "X\n" + literal[1] + "Y"),
            );
          else if (cell)
            expectedBody = retained.replace(
              "**AB**",
              breaking
                ? "**AB<br>**"
                : kind === "paste"
                  ? "**AB**<!---->X<br>Y"
                  : "**ABX<br>Y**",
            );
          else
            expectedBody = retained.replace(
              "**AB**",
              kind === "line"
                ? "**AB**\n" + continuation
                : kind === "paragraph"
                  ? "**AB**" + paragraph
                  : kind === "paste"
                    ? "**AB**" +
                      paragraph +
                      "X\n" +
                      continuation +
                      "Y" +
                      paragraph
                    : "**ABX**" + paragraph + "**Y**",
            );
        }
        const expected = expectedBody + "\n\nEnd";
        expect(next.doc.toString()).toBe(expected);
        if (expected.includes("*GH*"))
          expect(marked.parse(expected, { async: false })).toContain(
            "<em>GH</em>",
          );
        if (expected.includes("[x]"))
          expect(marked.parse(next.doc.toString(), { async: false })).toMatch(
            /<input[^>]*checked/u,
          );
        expect(
          undo({
            state: next,
            dispatch(tx) {
              next = tx.state;
            },
          }),
        ).toBe(true);
        expect(next.doc.toString()).toBe(text);
        expect(next.selection.eq(initial.selection)).toBe(true);
      }
    });

it("cross-container mixed code and table input preserves both carets, styles and the main range", () => {
  const text =
    "```js\nABCD\n```\n\n> - [x] *EFGH*\n\n> | H | N |\n> | --- | ---: |\n> | **IJKL** | 1 |\n\n$$\nMNOP\n$$\n\nEnd";
  const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.create(
      [
        EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
        EditorSelection.range(text.indexOf("OP"), text.indexOf("KL")),
      ],
      1,
    ),
  }).state;
  const spec = createSelectionInputTransaction(
    initial,
    [Text.of(["X", "Y"]), Text.of(["M", "N"])],
    "type",
  );
  expect(spec).not.toBeNull();
  let next = initial.update(spec!).state;
  const expected =
    "```js\nABX\nY\n```\n\n> - [x] *GH*\n\n> | H | N |\n> | --- | ---: |\n> | **IJM<br>N** |  |\n\n$$\nOP\n$$\n\nEnd";
  expect(next.doc.toString()).toBe(expected);
  expect(next.selection.ranges).toHaveLength(2);
  expect(next.selection.mainIndex).toBe(1);
  next = next.update({
    ...next.replaceSelection("Q"),
    userEvent: "input.type",
  }).state;
  expect(next.doc.toString()).toBe(
    expected.replace("Y\n", "YQ\n").replace("<br>N**", "<br>NQ**"),
  );
  expect(
    undo({
      state: next,
      dispatch(tx) {
        next = tx.state;
      },
    }),
  ).toBe(true);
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
  expect(next.selection.eq(initial.selection)).toBe(true);
});

it("cross-container literal paste grows colliding fences and preserves the outside quote branch", () => {
  const text = "> ```js\n> ABCD\n> ```\n\n- [x] *EFGH*\n\nEnd";
  const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(text.indexOf("GH"), text.indexOf("CD")),
  }).state;
  const spec = createSelectionInputTransaction(
    initial,
    [Text.of(["甲🙂", "```", "\tY"])],
    "paste",
  );
  expect(spec).not.toBeNull();
  let next = initial.update(spec!).state;
  expect(next.doc.toString()).toBe(
    "> ````js\n> AB甲🙂\n> ```\n> \tY\n> ````\n\n- [x] *GH*\n\nEnd",
  );
  expect(
    next.doc.sliceString(
      next.selection.main.head - 2,
      next.selection.main.head,
    ),
  ).toBe("\tY");
  expect(
    undo({
      state: next,
      dispatch(tx) {
        next = tx.state;
      },
    }),
  ).toBe(true);
  expect(next.doc.toString()).toBe(text);
  expect(next.selection.eq(initial.selection)).toBe(true);
});

for (const [mark, level] of [
  ["---", 2],
  ["===", 1],
] as const)
  for (const kind of ["delete", "line", "paste"] as const)
    it(`cross-container right Setext ${level} ${kind} preserves its heading and undo`, () => {
      const text = `\x60\x60\x60js\nABCD\n\x60\x60\x60\n\n> *EFGH*\n> ${mark}\n\nEnd`;
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.range(
          text.indexOf("GH"),
          text.indexOf("CD"),
        ),
      }).state;
      const spec =
        kind === "paste"
          ? createSelectionInputTransaction(
              initial,
              [Text.of(["X", "Y"])],
              "paste",
            )
          : createSelectionEditTransaction(initial, kind);
      expect(spec).not.toBeNull();
      let next = initial.update(spec!).state;
      const value = kind === "paste" ? "X\nY" : kind === "line" ? "\n" : "";
      expect(next.doc.toString()).toBe(
        `\x60\x60\x60js\nAB${value}\n\x60\x60\x60\n\n> *GH*\n> ${mark}\n\nEnd`,
      );
      expect(marked.parse(next.doc.toString(), { async: false })).toContain(
        `<h${level}><em>GH</em></h${level}>`,
      );
      expect(
        undo({
          state: next,
          dispatch(tx) {
            next = tx.state;
          },
        }),
      ).toBe(true);
      expect(next.doc.toString()).toBe(text);
      expect(next.selection.eq(initial.selection)).toBe(true);
    });
