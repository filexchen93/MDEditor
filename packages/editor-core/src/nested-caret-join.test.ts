import { isolateHistory, undo } from "@codemirror/commands";
import {
  EditorSelection,
  Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import { marked } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { nestedCaretJoinScenes } from "../../../tests/fixtures/nested-caret-join.mjs";

type State = ReturnType<typeof createSourceEditorState>;
it("keeps a parked text caret through a nested Setext conversion and one undo", () => {
  const text = "> > **ABQ**\n> > ---\n> >\n> > *CD*\n\nTailZ";
  const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.create(
      [
        EditorSelection.cursor(text.indexOf("Q")),
        EditorSelection.cursor(text.indexOf("CD")),
        EditorSelection.cursor(text.length),
      ],
      1,
    ),
  }).state;
  const joined = press(initial, "Backspace");
  expect(joined.doc.toString()).toBe("> > ## **AQ**<!---->*CD*\n\nTail");
  expect(joined.selection.mainIndex).toBe(1);
  restored(initial, joined);
});

it.each([
  "**AB**\n\n- **CD**\n  ---\n\n  **EF**\n\n  - child",
  "**AB**\n\n> ### **CD** ###\n\n**EF**",
])("keeps heading metadata out of a shared-middle join: %s", (text) => {
  const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.create(
      [
        EditorSelection.cursor(text.indexOf("CD")),
        EditorSelection.cursor(text.indexOf("EF")),
      ],
      1,
    ),
  }).state;
  const joined = press(initial, "Backspace");
  expect(joined.doc.toString()).toBe(
    "**AB**<!---->**CD**<!---->**EF**" +
      (text.includes("child") ? "\n\n- child" : ""),
  );
  expect(joined.selection.ranges.map((range) => range.head)).toEqual([4, 17]);
  restored(initial, joined);
});

it("removes a trailing quoted empty paragraph without damaging its styled neighbour", () => {
  const text = "> > **AB**\n> >\n> >";
  const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.cursor(text.length),
  }).state;
  const joined = press(initial, "Backspace");
  expect(joined.doc.toString()).toBe("> > **AB**");
  expect(joined.selection.main.head).toBe(8);
  restored(initial, joined);
});

it.each(["Backspace", "Delete"] as const)(
  "does not skip an empty intermediate list item on %s",
  (key) => {
    const text = "- **AB**\n- \n- *CD*";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.cursor(
        key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
      ),
    }).state;
    const next = press(initial, key);
    expect(next.doc.toString()).toBe(text);
    expect(next.selection.main.head).toBe(text.indexOf("- \n") + 2);
  },
);
it.each(["Backspace", "Delete"] as const)(
  "removes one extra quoted empty paragraph without merging distant text on %s",
  (key) => {
    const text = "> > **AB**\n> >\n> >\n> >\n> > *CD*";
    const expected = "> > **AB**\n> >\n> > *CD*";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.cursor(
        key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
      ),
    }).state;
    const joined = press(initial, key);
    expect(joined.doc.toString()).toBe(expected);
    expect(joined.selection.main.head).toBe(
      key === "Backspace" ? expected.indexOf("CD") : expected.indexOf("AB") + 2,
    );
    restored(initial, joined);
  },
);
function press(state: State, key: "Backspace" | "Delete") {
  let next = state;
  const view = {
    state,
    composing: false,
    dispatch(tx: Transaction | TransactionSpec) {
      next = tx instanceof Transaction ? tx.state : state.update(tx).state;
    },
  } as unknown as EditorView;
  const handled = state
    .facet(keymap)
    .flat()
    .filter((binding) => binding.key === key)
    .some((binding) => binding.run?.(view));
  expect(handled).toBe(true);
  return next;
}
function restored(before: State, after: State) {
  let next = after;
  expect(
    undo({
      state: next,
      dispatch(tx) {
        next = tx.state;
      },
    }),
  ).toBe(true);
  expect(next.doc.toString()).toBe(before.doc.toString());
  expect(next.selection.eq(before.selection)).toBe(true);
}

for (const [name, text, expected] of nestedCaretJoinScenes)
  for (const key of ["Backspace", "Delete"] as const)
    it(`${key} joins ${name} with its first identity, typing context and undo`, () => {
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.cursor(
          key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
        ),
      }).state;
      const joined = press(initial, key);
      expect(joined.doc.toString()).toBe(expected);
      expect(joined.selection.main.head).toBe(expected.indexOf("AB") + 2);
      expect(getMarkdownFormattingContext(joined).active.bold).toBe(true);
      const rendered = marked.parse(joined.doc.toString(), { async: false });
      expect(rendered).toContain("<strong>AB</strong>");
      expect(rendered).toContain("<em>CD</em>");
      const continued = joined.update(
        createSelectionInputTransaction(joined, [Text.of(["Q"])], "type") ?? {
          ...joined.replaceSelection("Q"),
          annotations: isolateHistory.of("full"),
          userEvent: "input.type",
        },
      ).state;
      expect(continued.doc.toString()).toBe(expected.replace("AB", "ABQ"));
      restored(joined, continued);
      restored(initial, joined);
    });

for (const [prefix, continuation] of [
  ["> > ", "> > "],
  ["- > ", "  > "],
  ["> - [x] ", ">   "],
] as const)
  for (const raw of [
    "~~~txt\nXY\n~~~",
    "$$\nXY\n$$",
    "| XY | Z |\n|---|---|\n| 1 | 2 |",
  ])
    for (const key of ["Backspace", "Delete"] as const)
      it(`${key} preserves and enters nested raw ${prefix} ${raw}`, () => {
        const text =
          `${prefix}**AB**\n${continuation.trimEnd()}\n` +
          raw
            .split("\n")
            .map((line) => continuation + line)
            .join("\n") +
          `\n${continuation.trimEnd()}\n${continuation}*CD*`;
        const initial = createSourceEditorState({
          text,
          mode: "hybrid",
        }).update({
          selection: EditorSelection.cursor(
            key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
          ),
        }).state;
        const next = press(initial, key);
        expect(next.doc.toString()).toBe(text);
        expect(next.selection.main.head).toBeGreaterThan(
          text.indexOf("AB") + 2,
        );
        expect(next.selection.main.head).toBeLessThan(text.indexOf("CD"));
      });

it.each(["Backspace", "Delete"] as const)(
  "preserves a task-first formula next to prose on %s",
  (key) => {
    const text =
      key === "Delete"
        ? "**AB**\n\n> - [x] $$\n>   XY\n>   $$"
        : "> - [x] $$\n>   XY\n>   $$\n\n*CD*";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.cursor(
        key === "Delete" ? text.indexOf("AB") + 2 : text.indexOf("CD"),
      ),
    }).state;
    const next = press(initial, key);
    expect(next.doc.toString()).toBe(text);
    expect(next.selection.main.head).toBe(
      text.indexOf("XY") + (key === "Backspace" ? 2 : 0),
    );
  },
);

it.each(["Backspace", "Delete"] as const)(
  "merges two independent nested joins with parked text and one undo on %s",
  (key) => {
    const a = nestedCaretJoinScenes.find(
      ([name]) => name === "nested quote paragraphs",
    )!;
    const b = nestedCaretJoinScenes.find(
      ([name]) => name === "root adopts an item and its child",
    )!;
    const text =
      a[1] +
      "\n\n" +
      b[1].replaceAll("AB", "EF").replaceAll("CD", "GH") +
      "\n\nTailZ";
    const expected =
      a[2] +
      "\n\n" +
      b[2].replaceAll("AB", "EF").replaceAll("CD", "GH") +
      "\n\nTail";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(
            key === "Backspace" ? text.indexOf("CD") : text.indexOf("AB") + 2,
          ),
          EditorSelection.cursor(
            key === "Backspace" ? text.indexOf("GH") : text.indexOf("EF") + 2,
          ),
          EditorSelection.cursor(
            text.indexOf("Z") + (key === "Backspace" ? 1 : 0),
          ),
        ],
        1,
      ),
    }).state;
    const joined = press(initial, key);
    expect(joined.doc.toString()).toBe(expected);
    expect(joined.selection.mainIndex).toBe(1);
    expect(joined.selection.ranges.map((range) => range.head)).toEqual([
      expected.indexOf("AB") + 2,
      expected.indexOf("EF") + 2,
      expected.length,
    ]);
    restored(initial, joined);
  },
);

it("joins a shared middle item at two carets without dropping its prose or descendants", () => {
  const text = "**AB**\n\n- **CD**\n\n  **EF**\n\n  - child";
  const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.create(
      [
        EditorSelection.cursor(text.indexOf("CD")),
        EditorSelection.cursor(text.indexOf("EF")),
      ],
      1,
    ),
  }).state;
  const joined = press(initial, "Backspace");
  expect(joined.doc.toString()).toBe(
    "**AB**<!---->**CD**<!---->**EF**\n\n- child",
  );
  expect(joined.selection.ranges.map((range) => range.head)).toEqual([4, 17]);
  expect(joined.selection.mainIndex).toBe(1);
  restored(initial, joined);
});
