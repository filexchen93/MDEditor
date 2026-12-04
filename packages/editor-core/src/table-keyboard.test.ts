import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { redo, undo, undoDepth } from "@codemirror/commands";
import { expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { dispatchEditorTransactions } from "./selection-history.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import type { EditorView } from "@codemirror/view";
import type { Transaction, TransactionSpec } from "@codemirror/state";
import { findTablePosition, tableCellRange } from "./table.js";
import {
  matchTableKeyboardShortcut,
  prepareTableKeyboardCommand,
} from "./table-keyboard.js";

const rows = [
  "| A | B | C |",
  "| :--- | ---: | --- |",
  "| 中文🙂 | **bold** | c1 |",
  "| next | kept | c2 |",
];

for (const command of ["selectCell", "selectRow", "deleteRow"] as const)
  it(`handles ${command} in an omitted third cell`, () => {
    const text =
      "Before\n\n| A | B | C |\n| --- | --- | --- |\n| short |\n\nAfter";
    let state = at(text, "short");
    const target = findTablePosition(state)!;
    const owner = { from: target.from, to: target.to, row: 1, column: 2 };
    const empty = tableCellRange(state, owner.from, owner.to, 1, 2)!;
    state = state.update({ selection: { anchor: empty.from } }).state;
    const plan = prepareTableKeyboardCommand(state, command, owner)!;
    expect(plan).not.toBeNull();
    const next = state.update(plan.transaction).state;
    if (command === "selectCell") {
      expect(plan.column).toBe(2);
      expect(next.selection.main.from).toBe(empty.from);
      expect(next.selection.main.empty).toBe(true);
    }
    if (command === "selectRow")
      expect(
        next.sliceDoc(next.selection.main.from, next.selection.main.to),
      ).toBe("| short |");
    if (command === "deleteRow") {
      expect(next.doc.toString()).toBe(text.replace("| short |\n", ""));
      const after = findTablePosition(next)!;
      expect(next.selection.main.head).toBe(
        tableCellRange(next, after.from, after.to, 0, 2)!.from,
      );
    }
  });

it("rejects stale bounds and invalid preview coordinates", () => {
  const state = at(rows.join("\n"), "bold"),
    target = findTablePosition(state)!;
  const owner = { from: target.from, to: target.to, row: 1, column: 2 };
  for (const change of [
    { from: owner.from + 1 },
    { to: owner.to - 1 },
    { row: 3 },
    { row: -1 },
    { column: 3 },
    { column: -1 },
    { column: 1.5 },
  ])
    for (const command of ["selectCell", "selectRow", "deleteRow"] as const)
      expect(
        prepareTableKeyboardCommand(state, command, { ...owner, ...change }),
      ).toBeNull();
});
it("keeps row ownership at its final pipe without capturing the following paragraph", () => {
  const text =
    "Before\n\n| A | B | C |\n| --- | --- | --- |\n| short |\n\nAfter";
  let state = at(text, "short");
  state = state.update({
    selection: { anchor: text.indexOf("short") + "short |".length },
  }).state;
  const plan = prepareTableKeyboardCommand(state, "selectRow")!;
  expect(plan).not.toBeNull();
  const next = state.update(plan.transaction).state;
  expect(next.sliceDoc(next.selection.main.from, next.selection.main.to)).toBe(
    "| short |",
  );
  expect(
    state
      .update(prepareTableKeyboardCommand(state, "deleteRow")!.transaction)
      .newDoc.toString(),
  ).toBe(text.replace("| short |\n", ""));
  state = state.update({ selection: { anchor: state.doc.length } }).state;
  for (const command of ["selectCell", "selectRow", "deleteRow"] as const)
    expect(prepareTableKeyboardCommand(state, command)).toBeNull();
});
it("selects a missing read-only cell without deleting its row", () => {
  const text = "| A | B | C |\n| --- | --- | --- |\n| short |";
  let state = at(text, "short", true);
  const target = findTablePosition(state)!,
    owner = { from: target.from, to: target.to, row: 1, column: 2 },
    empty = tableCellRange(state, owner.from, owner.to, 1, 2)!;
  state = state.update({ selection: { anchor: empty.from } }).state;
  for (const command of ["selectCell", "selectRow"] as const) {
    const plan = prepareTableKeyboardCommand(state, command, owner)!;
    expect(plan).not.toBeNull();
    expect(state.update(plan.transaction).newDoc.eq(state.doc)).toBe(true);
  }
  expect(
    prepareTableKeyboardCommand(state, "deleteRow", owner)!.transaction.changes,
  ).toBeUndefined();
});
function at(text: string, needle: string, readOnly = false) {
  let state = createSourceEditorState({ text, mode: "source", readOnly });
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  state = state.update({
    selection: { anchor: text.indexOf(needle) + 1 },
  }).state;
  return state;
}
for (const platform of ["Win32", "Linux x86_64", "MacIntel"])
  for (const [key, shiftKey, command] of [
    ["e", false, "selectCell"],
    ["L", false, "selectRow"],
    ["Backspace", true, "deleteRow"],
  ] as const)
    it(`${platform} ${command} matches only the intended chord`, () => {
      const event = {
        key,
        shiftKey,
        ctrlKey: platform !== "MacIntel",
        metaKey: platform === "MacIntel",
        altKey: false,
      };
      expect(matchTableKeyboardShortcut(event, platform)).toBe(command);
      for (const changed of [
        { altKey: true },
        { ctrlKey: false, metaKey: false },
        { ctrlKey: true, metaKey: true },
        { shiftKey: !shiftKey },
      ])
        expect(
          matchTableKeyboardShortcut({ ...event, ...changed }, platform),
        ).toBeNull();
    });
for (const prefix of ["", "> ", "- ", "> - "])
  for (const command of ["selectCell", "selectRow", "deleteRow"] as const)
    it(`${prefix}${command} preserves authored source and history`, () => {
      const table = rows
        .map(
          (line, i) => (i === 0 ? prefix : prefix.replace("- ", "  ")) + line,
        )
        .join("\n");
      const text = "Before\n\n" + table + "\n\nAfter";
      const initial = at(text, "bold");
      const plan = prepareTableKeyboardCommand(initial, command)!;
      expect(plan).not.toBeNull();
      let state = initial.update(plan.transaction).state;
      if (command === "deleteRow") {
        expect(state.doc.toString()).toBe(text.replace(/^.*中文🙂.*\n/mu, ""));
        expect(undoDepth(state)).toBe(1);
        expect(
          undo({
            state,
            dispatch: (tr) => {
              state = tr.state;
            },
          }),
        ).toBe(true);
        expect(state.doc.toString()).toBe(text);
        expect(state.selection.main).toEqual(initial.selection.main);
        expect(
          redo({
            state,
            dispatch: (tr) => {
              state = tr.state;
            },
          }),
        ).toBe(true);
        expect(state.doc.toString()).not.toBe(text);
      } else {
        expect(state.doc.toString()).toBe(text);
        expect(
          state.sliceDoc(state.selection.main.from, state.selection.main.to),
        ).toBe(
          command === "selectCell"
            ? "**bold**"
            : prefix.replace("- ", "  ") + rows[2],
        );
        expect(undoDepth(state)).toBe(0);
      }
    });
it.each(["A", "bold"])(
  "selects %s without editing a read-only document",
  (needle) => {
    const initial = at(rows.join("\n"), needle, true);
    for (const command of ["selectCell", "selectRow", "deleteRow"] as const) {
      const plan = prepareTableKeyboardCommand(initial, command)!;
      const next = initial.update(plan.transaction).state;
      expect(next.doc.eq(initial.doc)).toBe(true);
      expect(undoDepth(next)).toBe(0);
      if (command === "deleteRow")
        expect(plan.transaction.changes).toBeUndefined();
      else expect(next.selection.main.empty).toBe(false);
    }
  },
);

it.each(["selectCell", "selectRow"] as const)(
  "%s deletion replays a valid caret through repeated undo and redo",
  (command) => {
    let state = at(rows.join("\n"), "bold");
    const view = {
      get state() {
        return state;
      },
      update(transactions: readonly Transaction[]) {
        for (const tr of transactions) state = tr.state;
      },
      dispatch(spec: TransactionSpec) {
        dispatchEditorTransactions(
          [state.update(spec)],
          view as unknown as EditorView,
        );
      },
    };
    view.dispatch(prepareTableKeyboardCommand(state, command)!.transaction);
    const selected = state.selection;
    view.dispatch(prepareTableKeyboardCommand(state, "deleteRow")!.transaction);
    const check = () => {
      for (const range of state.selection.ranges) {
        expect(range.from).toBeLessThanOrEqual(range.to);
        expect(range.from).toBeGreaterThanOrEqual(0);
        expect(range.to).toBeLessThanOrEqual(state.doc.length);
      }
      expect(() => getMarkdownFormattingContext(state)).not.toThrow();
    };
    for (let i = 0; i < 3; i++) {
      expect(
        undo({
          state,
          dispatch: (tr) =>
            dispatchEditorTransactions([tr], view as unknown as EditorView),
        }),
      ).toBe(true);
      expect(state.doc.toString()).toBe(rows.join("\n"));
      if (i === 0) expect(state.selection.eq(selected)).toBe(true);
      check();
      expect(
        redo({
          state,
          dispatch: (tr) =>
            dispatchEditorTransactions([tr], view as unknown as EditorView),
        }),
      ).toBe(true);
      expect(state.doc.toString()).toBe([rows[0], rows[1], rows[3]].join("\n"));
      check();
    }
  },
);
it("protects the header and cross-row selections and consumes them without edits", () => {
  const text = rows.join("\n");
  const header = at(text, "A");
  expect(
    prepareTableKeyboardCommand(header, "deleteRow")?.transaction.changes,
  ).toBeUndefined();
  const selected = header.update({
    selection: EditorSelection.single(text.indexOf("A"), text.indexOf("bold")),
  }).state;
  expect(
    prepareTableKeyboardCommand(selected, "deleteRow")?.transaction.changes,
  ).toBeUndefined();
});
it("deletes one selected body row and the last row in a separate undo transaction", () => {
  let state = at(rows.join("\n"), "bold");
  state = state.update(
    prepareTableKeyboardCommand(state, "selectRow")!.transaction,
  ).state;
  state = state.update(
    prepareTableKeyboardCommand(state, "deleteRow")!.transaction,
  ).state;
  expect(state.doc.toString()).toBe([rows[0], rows[1], rows[3]].join("\n"));
  state = state.update({
    selection: { anchor: state.doc.toString().indexOf("kept") },
  }).state;
  state = state.update(
    prepareTableKeyboardCommand(state, "deleteRow")!.transaction,
  ).state;
  expect(state.doc.toString()).toBe(rows.slice(0, 2).join("\n"));
  expect(undoDepth(state)).toBe(2);
});
it.each(["outside", "code", "delimiter", "multiple ranges"])(
  "leaves %s to the existing editor routing",
  (kind) => {
    const text =
      kind === "code"
        ? "```\n" + rows.join("\n") + "\n```"
        : rows.join("\n") + "\n\noutside";
    let state = at(
      text,
      kind === "outside" ? "outside" : kind === "delimiter" ? "---:" : "bold",
    );
    if (kind === "multiple ranges")
      state = state.update({
        selection: EditorSelection.create([
          EditorSelection.cursor(1),
          EditorSelection.cursor(text.indexOf("bold")),
        ]),
      }).state;
    for (const command of ["selectCell", "selectRow", "deleteRow"] as const)
      expect(prepareTableKeyboardCommand(state, command)).toBeNull();
  },
);

it.each([
  "$$\n" + rows.join("\n") + "\n$$",
  "<div>\n" + rows.join("\n") + "\n</div>",
  "---\n" + rows.join("\n") + "\n---\n\nAfter",
])("does not reinterpret protected table-shaped content in %s", (text) => {
  const state = at(text, "bold");
  for (const command of ["selectCell", "selectRow", "deleteRow"] as const)
    expect(prepareTableKeyboardCommand(state, command)).toBeNull();
});

it("keeps CRLF source and surrounding paragraphs through deletion and undo", () => {
  const text = "Before\r\n\r\n" + rows.join("\r\n") + "\r\n\r\nAfter";
  let state = createSourceEditorState({
    text,
    mode: "source",
    lineSeparator: "\r\n",
  });
  state = state.update({
    selection: { anchor: state.doc.toString().indexOf("bold") },
  }).state;
  state = state.update(
    prepareTableKeyboardCommand(state, "deleteRow")!.transaction,
  ).state;
  expect(state.sliceDoc()).toBe(
    text.replace("| 中文🙂 | **bold** | c1 |\r\n", ""),
  );
  undo({
    state,
    dispatch: (tr) => {
      state = tr.state;
    },
  });
  expect(state.sliceDoc()).toBe(text);
});

it.each([
  ["| A | B |\n| --- | --- |\n| a\\|b | kept |", "a\\|b", "a\\|b"],
  ["| A | B |\n| --- | --- |\n| `a|b` | kept |", "a|b", "`a|b`"],
  ["| A | B | C |\n| --- | --- | --- |\n| short |", "short", "short"],
])("selects exact authored cells in %s", (text, needle, expected) => {
  const state = at(text, needle);
  const result = state.update(
    prepareTableKeyboardCommand(state, "selectCell")!.transaction,
  ).state;
  expect(
    result.sliceDoc(result.selection.main.from, result.selection.main.to),
  ).toBe(expected);
  expect(result.doc.eq(state.doc)).toBe(true);
});
