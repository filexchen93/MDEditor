import { undo } from "@codemirror/commands";
import { EditorSelection, Text } from "@codemirror/state";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createSelectionEditTransaction,
  createSelectionLineBreakTransaction,
} from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { typingStyleComposition } from "./typing-style.js";
import { createTableSelectionEdit } from "./table-selection.js";

function selected(text: string, reverse = false) {
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(
      text.indexOf(reverse ? "GH" : "CD"),
      text.indexOf(reverse ? "CD" : "GH"),
    ),
  }).state;
}
const html = (text: string) => marked.parse(text, { async: false }).trim();
describe("selection editing within a table", () => {
  it.each([
    [
      "| H | K |\n| :--- | ---: |\n| **ABCD** | *EFGH* |",
      "| H | K |\n| :--- | ---: |\n| **AB** | *GH* |",
    ],
    [
      "| H | K |\n| :--- | ---: |\n| **ABCD** | selected |\n| selected | *EFGH* |\n| keep | row |",
      "| H | K |\n| :--- | ---: |\n| **AB** |  |\n|  | *GH* |\n| keep | row |",
    ],
    [
      "| **ABCD** | selected |\n| :--- | ---: |\n| selected | *EFGH* |",
      "| **AB** |  |\n| :--- | ---: |\n|  | *GH* |",
    ],
    [
      '| H | K |\n| :--- | ---: |\n| [**ABCD**](one.md "first")[*EFGH*](two.md "second") | keep |',
      '| H | K |\n| :--- | ---: |\n| [**AB**](one.md "first")[*GH*](two.md "second") | keep |',
    ],
  ])(
    "deletes a linear range with table structure and unselected content intact: %s",
    (text, expected) => {
      for (const reverse of [false, true]) {
        const initial = selected(text, reverse);
        const spec = createSelectionEditTransaction(initial, "delete");
        expect(spec).not.toBeNull();
        let next = initial.update(spec!).state;
        expect(next.doc.toString()).toBe(expected);
        expect(html(next.doc.toString())).toContain("<table>");
        expect(html(next.doc.toString())).not.toContain("CD");
        expect(html(next.doc.toString())).toContain("GH");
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
    },
  );
  it.each([
    ["**ABCD**", "**ABX\\|Z<br>Y**", "<strong>ABX|Z<br>Y</strong>"],
    ["`ABCD`", "`ABX\\|Z`<br>`Y`", "<code>ABX|Z</code><br><code>Y</code>"],
  ])(
    "multiline typing preserves the starting cell style: %s",
    (left, expected, visible) => {
      const text = `| H | K |\n| :--- | ---: |\n| ${left} | *EFGH* |`;
      const initial = selected(text, true);
      const spec = createSelectionInputTransaction(
        initial,
        [Text.of(["X|Z", "Y"])],
        "type",
      );
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        `| H | K |\n| :--- | ---: |\n| ${expected} | *GH* |`,
      );
      expect(html(next.doc.toString())).toContain(visible);
    },
  );
  it.each(["paragraph", "line"] as const)(
    "selected %s stays in the cell",
    (kind) => {
      const text = "| H | K |\n| :--- | ---: |\n| **ABCD** | *EFGH* |";
      const initial = selected(text);
      const spec =
        kind === "line"
          ? createSelectionLineBreakTransaction(initial)
          : createSelectionEditTransaction(initial, kind);
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        "| H | K |\n| :--- | ---: |\n| **AB**<br> | *GH* |",
      );
      expect(html(next.doc.toString())).toContain(
        '<td align="left"><strong>AB</strong><br></td>',
      );
    },
  );
  it("pastes its own link into the starting cell without nesting targets", () => {
    const text =
      '| H | K |\n| :--- | ---: |\n| [**ABCD**](one.md "first") | [*EFGH*](two.md "second") |';
    const initial = selected(text, true);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["[X|Z](new.md)", "Y"])],
      "paste",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      '| H | K |\n| :--- | ---: |\n| [**AB**](one.md "first")<!---->[X\\|Z](new.md)<br>Y | [*GH*](two.md "second") |',
    );
    expect(html(next.doc.toString()).match(/<a /gu) ?? []).toHaveLength(3);
  });
  it.each(["[ABCD][]", "[ABCD]", "[**ABCD**][ABCD]"])(
    "retains shared definitions when shortening %s",
    (left) => {
      const text = `| H | K |\n| --- | --- |\n| ${left} | [*EFGH*][right] |\n\n[ABCD]: one.md "first"\n[right]: two.md "second"`;
      const initial = selected(text, true);
      const spec = createSelectionInputTransaction(
        initial,
        [Text.of(["X|Z", "Y"])],
        "type",
      );
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        `| H | K |\n| --- | --- |\n| [${left.includes("**") ? "**ABX\\|Z<br>Y**" : "ABX\\|Z<br>Y"}][ABCD] | [*GH*][right] |\n\n[ABCD]: one.md "first"\n[right]: two.md "second"`,
      );
      expect(html(next.doc.toString())).toContain(
        '<a href="one.md" title="first">',
      );
      expect(html(next.doc.toString())).toContain(
        '<a href="two.md" title="second"><em>GH</em></a>',
      );
    },
  );
  it.each(["ABCD", "**ABCD**", '[**ABCD**](one.md "title")', "`ABCD`"])(
    "deletes a complete visible cell label without empty shells: %s",
    (value) => {
      const text = `| H | K |\n| --- | --- |\n| ${value} | keep |`;
      const from = text.indexOf("ABCD");
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.range(from + 4, from),
      }).state;
      const spec = createSelectionEditTransaction(initial, "delete");
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe("| H | K |\n| --- | --- |\n|  | keep |");
      expect(next.selection.main.head).toBe(
        "| H | K |\n| --- | --- |\n| ".length,
      );
    },
  );
  it("keeps row spacing, escaped pipes, empty and short rows outside the selection", () => {
    const text =
      "| H | K | L |\n|:---|---:|:---:|\n|  **ABCD**  |  |\n| selected | *EFGH* | keep\\|pipe |\n| short |";
    const initial = selected(text);
    const spec = createSelectionEditTransaction(initial, "delete");
    expect(spec).not.toBeNull();
    expect(initial.update(spec!).state.doc.toString()).toBe(
      "| H | K | L |\n|:---|---:|:---:|\n|  **AB**  |  |\n|  | *GH* | keep\\|pipe |\n| short |",
    );
  });
  it.each(["**", "`"])(
    "continues typing after a selected cell break in %s",
    (marker) => {
      const text = `| H | K |\n| --- | --- |\n| ${marker}ABCD${marker} | *EFGH* |`;
      const initial = selected(text, true);
      const spec = createSelectionLineBreakTransaction(initial);
      expect(spec).not.toBeNull();
      let next = initial.update(spec!).state;
      next = next.update({
        changes: { from: next.selection.main.head, insert: "X" },
        selection: EditorSelection.cursor(next.selection.main.head + 1),
        userEvent: "input.type",
      }).state;
      expect(next.doc.toString()).toBe(
        `| H | K |\n| --- | --- |\n| ${marker}AB${marker}<br>${marker}X${marker} | *GH* |`,
      );
      expect(html(next.doc.toString())).toContain(
        marker === "`"
          ? "<code>AB</code><br><code>X</code>"
          : "<strong>AB</strong><br><strong>X</strong>",
      );
    },
  );
  it("keeps literal HTML text in inline code while encoding real newlines", () => {
    const text = "| H | K |\n| --- | --- |\n| `ABCD` | *EFGH* |";
    const spec = createSelectionInputTransaction(
      selected(text),
      [Text.of(["<br>", "Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = selected(text).update(spec!).state;
    expect(next.doc.toString()).toBe(
      "| H | K |\n| --- | --- |\n| `AB<br>`<br>`Y` | *GH* |",
    );
    expect(html(next.doc.toString())).toContain(
      "<code>AB&lt;br&gt;</code><br><code>Y</code>",
    );
  });
  it("preserves separate disjoint edits and the main cursor in two tables", () => {
    const table = "| H | K |\n| --- | --- |\n| **ABCD** | *EFGH* |";
    const text = table + "\n\nkeep\n\n" + table;
    const first = EditorSelection.range(text.indexOf("GH"), text.indexOf("CD"));
    const last = EditorSelection.range(
      text.lastIndexOf("CD"),
      text.lastIndexOf("GH"),
    );
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create([first, last], 1),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"]), Text.of(["Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    let next = initial.update(spec!).state;
    const expected =
      "| H | K |\n| --- | --- |\n| **ABX** | *GH* |\n\nkeep\n\n| H | K |\n| --- | --- |\n| **ABY** | *GH* |";
    expect(next.doc.toString()).toBe(expected);
    expect(next.selection.mainIndex).toBe(1);
    expect(
      next.doc.sliceString(
        next.selection.main.head - 1,
        next.selection.main.head,
      ),
    ).toBe("Y");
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
  it("balances two disjoint ranges within one cell", () => {
    const text = "| H |\n| --- |\n| **ABCD** *EFGH* |";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("BC"), text.indexOf("BC") + 2),
          EditorSelection.range(text.indexOf("FG"), text.indexOf("FG") + 2),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionEditTransaction(initial, "delete");
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "| H |\n| --- |\n| **A**<!---->**D** *E*<!---->*H* |",
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(html(next.doc.toString())).toContain(
      "<strong>A</strong><!----><strong>D</strong> <em>E</em><!----><em>H</em>",
    );
  });
  it.each(["[AB](one-CD.md)", '[AB](one.md "CD")', "$ABCD$"])(
    "keeps partial metadata and inline math on the source path: %s",
    (left) => {
      const text = `| H | K |\n| --- | --- |\n| ${left} | *EFGH* |`;
      expect(
        createSelectionEditTransaction(selected(text), "delete"),
      ).toBeNull();
    },
  );
  it("retains read-only and composition guards", () => {
    const text = "| H | K |\n| --- | --- |\n| **ABCD** | *EFGH* |";
    const locked = selected(text);
    const readOnly = createSourceEditorState({
      text,
      mode: "hybrid",
      readOnly: true,
    }).update({ selection: locked.selection }).state;
    expect(createSelectionEditTransaction(readOnly, "delete")).toBeNull();
    const composing = locked.update({
      effects: typingStyleComposition.of(true),
    }).state;
    expect(
      createSelectionInputTransaction(composing, [Text.of(["X"])], "type"),
    ).toBeNull();
  });
  it("does not use the cell adapter for separator endpoints, including nested tables", () => {
    for (const text of [
      "> | H | K |\n> | --- | --- |\n> | ABCD | EFGH |",
      "| H | K |\n| --- | --- |\n| ABCD | EFGH |",
    ]) {
      const initial = selected(text);
      const source = initial.update({
        selection: EditorSelection.range(
          text.indexOf("---") + 1,
          text.indexOf("GH"),
        ),
      }).state;
      expect(
        createTableSelectionEdit(
          source,
          "delete",
          false,
          () => {
            throw new Error("unexpected inline adapter");
          },
          () => null,
        ),
      ).toBeNull();
    }
  });
  it("starts a replacement in an empty cell without removing its delimiters", () => {
    const text = "| H | K |\n| --- | --- |\n|  | *EFGH* |";
    const from = text.indexOf("|  |") + 2;
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.range(text.indexOf("GH"), from),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe("| H | K |\n| --- | --- |\n| X | *GH* |");
    expect(html(next.doc.toString())).toContain("<td>X</td>");
  });
  it("keeps an existing cell break, escaped code pipe and Unicode while shortening text", () => {
    const text = "| H | K |\n| --- | --- |\n| `中\\|🙂ABCD` | *EFGH<br>保留* |";
    const initial = selected(text);
    const spec = createSelectionEditTransaction(initial, "delete");
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "| H | K |\n| --- | --- |\n| `中\\|🙂AB` | *GH<br>保留* |",
    );
    expect(html(next.doc.toString())).toContain("<code>中|🙂AB</code>");
    expect(html(next.doc.toString())).toContain("<em>GH<br>保留</em>");
  });
  it("continues typing and independently undoes multiline code replacement", () => {
    const text =
      '| H | K |\n| --- | --- |\n| [`ABCD`](one.md "title") | *EFGH* |';
    const initial = selected(text, true);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X|Z", "Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    let next = initial.update(spec!).state;
    const replacement =
      '| H | K |\n| --- | --- |\n| [`ABX\\|Z`<br>`Y`](one.md "title") | *GH* |';
    expect(next.doc.toString()).toBe(replacement);
    next = next.update({
      changes: { from: next.selection.main.head, insert: "Q" },
      selection: EditorSelection.cursor(next.selection.main.head + 1),
      userEvent: "input.type",
    }).state;
    expect(next.doc.toString()).toBe(replacement.replace("`Y`", "`YQ`"));
    expect(html(next.doc.toString()).match(/<a /gu)).toHaveLength(1);
    expect(
      undo({
        state: next,
        dispatch(tx) {
          next = tx.state;
        },
      }),
    ).toBe(true);
    expect(next.doc.toString()).toBe(replacement);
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
  it("keeps CRLF serialization and makes cut a single undo", () => {
    const lf = "| H | K |\n| --- | --- |\n| **ABCD** | *EFGH* |";
    const text = lf.replaceAll("\n", "\r\n");
    const initial = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    }).update({
      selection: EditorSelection.range(lf.indexOf("GH"), lf.indexOf("CD")),
    }).state;
    const spec = createSelectionInputTransaction(initial, [Text.empty], "cut");
    expect(spec).not.toBeNull();
    let next = initial.update(spec!).state;
    expect(next.sliceDoc()).toBe(
      "| H | K |\r\n| --- | --- |\r\n| **AB** | *GH* |",
    );
    expect(
      undo({
        state: next,
        dispatch(tx) {
          next = tx.state;
        },
      }),
    ).toBe(true);
    expect(next.sliceDoc()).toBe(text);
    expect(next.selection.eq(initial.selection)).toBe(true);
  });
});
