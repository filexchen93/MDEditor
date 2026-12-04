import { undo } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  Text,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createSelectionEditTransaction,
  createSelectionLineBreakTransaction,
} from "./block-editing.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { stabilizeInsertedCodeFences } from "./structural-selection.js";
import { typingStyleComposition } from "./typing-style.js";

const table = "| H | K |\n| :--- | ---: |\n| **ABCD** | *EFGH* |";
const prose = "**IJKL**\n\n*MNOP*";
function mixed(text = table + "\n\n" + prose, reverse = false) {
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.create(
      [
        EditorSelection.range(
          text.indexOf(reverse ? "GH" : "CD"),
          text.indexOf(reverse ? "CD" : "GH"),
        ),
        EditorSelection.range(
          text.indexOf(reverse ? "OP" : "KL"),
          text.indexOf(reverse ? "KL" : "OP"),
        ),
      ],
      1,
    ),
  }).state;
}
const html = (text: string) => marked.parse(text, { async: false }).trim();
function restore(initial: EditorState, next: EditorState) {
  expect(
    undo({
      state: next,
      dispatch(tx) {
        next = tx.state;
      },
    }),
  ).toBe(true);
  expect(next.doc.toString()).toBe(initial.doc.toString());
  expect(next.selection.eq(initial.selection)).toBe(true);
}
function press(
  initial: EditorState,
  key: "Enter" | "ShiftEnter" | "Backspace" | "Delete",
) {
  let next = initial;
  const view = {
    state: initial,
    composing: false,
    dispatch(tx: Transaction | TransactionSpec) {
      next = tx instanceof Transaction ? tx.state : next.update(tx).state;
    },
  } as unknown as EditorView;
  const handled = initial
    .facet(keymap)
    .flat()
    .filter((binding) => binding.key === (key === "ShiftEnter" ? "Enter" : key))
    .some((binding) =>
      key === "ShiftEnter" ? binding.shift?.(view) : binding.run?.(view),
    );
  expect(handled).toBe(true);
  return next;
}
describe("mixed table and prose editing", () => {
  it.each([false, true])(
    "inherits styles from the advanced parser context rather than a stale cached tree, code=%s",
    (code) => {
      const prefix = "prefix\n\n".repeat(750);
      const marker = code ? "`" : "**";
      const text =
        prefix +
        table
          .replace("**ABCD**", `[${marker}ABCD${marker}](one.md "first")`)
          .replace("*EFGH*", '[*EFGH*](two.md "second")') +
        '\n\n[**IJKL**](three.md "third")\n\n[*MNOP*](four.md "fourth")';
      const initial = mixed(text, true);
      const cached = syntaxTree(initial);
      expect(cached.length).toBeLessThan(text.indexOf("ABCD"));
      const advanced = ensureSyntaxTree(initial, initial.doc.length, 1000);
      expect(advanced).not.toBeNull();
      expect(syntaxTree(initial)).toBe(cached);
      const spec = createSelectionInputTransaction(
        initial,
        [Text.of(["X|Z", "Y"]), Text.of(["X|Z", "Y"])],
        "type",
      );
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      const expected =
        prefix +
        table
          .replace(
            "**ABCD**",
            `[${code ? "`ABX\\|Z`<br>`Y`" : "**ABX\\|Z<br>Y**"}](one.md "first")`,
          )
          .replace("*EFGH*", '[*GH*](two.md "second")') +
        '\n\n[**IJX\\|Z**](three.md "third")\n\n[**Y**](three.md "third")[*OP*](four.md "fourth")';
      expect(next.doc.toString()).toBe(expected);
      restore(initial, next);
    },
  );
  it.each([false, true])(
    "preserves independent visible links with a common multiline payload, code=%s",
    (code) => {
      const marker = code ? "`" : "**";
      const text =
        table
          .replace("**ABCD**", `[${marker}ABCD${marker}](one.md "first")`)
          .replace("*EFGH*", '[*EFGH*](two.md "second")') +
        '\n\n[**IJKL**](three.md "third")\n\n[*MNOP*](four.md "fourth")';
      const initial = mixed(text, true);
      const spec = createSelectionInputTransaction(
        initial,
        [Text.of(["X|Z", "Y"]), Text.of(["X|Z", "Y"])],
        "type",
      );
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      const expected =
        table
          .replace(
            "**ABCD**",
            `[${code ? "`ABX\\|Z`<br>`Y`" : "**ABX\\|Z<br>Y**"}](one.md "first")`,
          )
          .replace("*EFGH*", '[*GH*](two.md "second")') +
        '\n\n[**IJX\\|Z**](three.md "third")\n\n[**Y**](three.md "third")[*OP*](four.md "fourth")';
      expect(next.doc.toString()).toBe(expected);
      const rendered = html(expected);
      expect(rendered).toContain(
        code
          ? "<code>ABX|Z</code><br><code>Y</code>"
          : "<strong>ABX|Z<br>Y</strong>",
      );
      expect(rendered).toContain(
        '<a href="three.md" title="third"><strong>IJX|Z</strong></a>',
      );
      expect(rendered).toContain(
        '<a href="three.md" title="third"><strong>Y</strong></a><a href="four.md" title="fourth"><em>OP</em></a>',
      );
      restore(initial, next);
    },
  );
  it.each(["Enter", "ShiftEnter"] as const)(
    "splits a same-paragraph prose range alongside a table through %s",
    (key) => {
      const text = table + "\n\n**IJKL**";
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.create(
          [
            EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
            EditorSelection.range(text.indexOf("JK"), text.indexOf("JK") + 2),
          ],
          1,
        ),
      }).state;
      const next = press(initial, key);
      expect(next.doc.toString()).toBe(
        table.replace("ABCD**", "AB**<br>").replace("EFGH", "GH") +
          "\n\n" +
          (key === "Enter" ? "**I**\n\n**L**" : "**I\nL**"),
      );
      restore(initial, next);
    },
  );
  it("keeps independent reference identities and definitions in table and prose input", () => {
    const text =
      table
        .replace("**ABCD**", "[**ABCD**][a]")
        .replace("*EFGH*", "[*EFGH*][b]") +
      '\n\n[**IJKL**][a]\n\n[*MNOP*][b]\n\n[a]: one.md "first"\n[b]: two.md "second"';
    const initial = mixed(text, true);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"]), Text.of(["Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    const rendered = html(next.doc.toString());
    expect(rendered).toContain(
      '<a href="one.md" title="first"><strong>ABX</strong></a>',
    );
    expect(rendered).toContain(
      '<a href="two.md" title="second"><em>GH</em></a>',
    );
    expect(rendered).toContain(
      '<a href="one.md" title="first"><strong>IJY</strong></a>',
    );
    expect(rendered).toContain(
      '<a href="two.md" title="second"><em>OP</em></a>',
    );
    expect(
      next.doc.toString().endsWith('[a]: one.md "first"\n[b]: two.md "second"'),
    ).toBe(true);
    expect(next.selection.mainIndex).toBe(1);
    restore(initial, next);
  });
  it("composes independent tables and prose in document order with the first main cursor", () => {
    const text = table + "\n\n" + prose + "\n\n" + table;
    const base = mixed(text);
    const initial = base.update({
      selection: EditorSelection.create(
        [
          ...base.selection.ranges,
          EditorSelection.range(text.lastIndexOf("CD"), text.lastIndexOf("GH")),
        ],
        0,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"]), Text.of(["Y"]), Text.of(["Z"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      table.replace("ABCD", "ABX").replace("EFGH", "GH") +
        "\n\n**IJY**<!---->*OP*\n\n" +
        table.replace("ABCD", "ABZ").replace("EFGH", "GH"),
    );
    expect(next.selection.mainIndex).toBe(0);
    restore(initial, next);
  });
  it("keeps mixed read-only and composition input unchanged", () => {
    const initial = mixed();
    const locked = createSourceEditorState({
      text: initial.doc.toString(),
      mode: "hybrid",
      readOnly: true,
    }).update({ selection: initial.selection }).state;
    for (const kind of ["delete", "line", "paragraph"] as const)
      expect(createSelectionEditTransaction(locked, kind)).toBeNull();
    for (const kind of ["type", "paste"] as const)
      expect(
        createSelectionInputTransaction(
          locked,
          [Text.of(["X"]), Text.of(["Y"])],
          kind,
        ),
      ).toBeNull();
    const composing = initial.update({
      effects: typingStyleComposition.of(true),
    }).state;
    expect(
      createSelectionInputTransaction(
        composing,
        [Text.of(["X"]), Text.of(["Y"])],
        "type",
      ),
    ).toBeNull();
    expect(locked.doc.toString()).toBe(initial.doc.toString());
    expect(composing.doc.toString()).toBe(initial.doc.toString());
  });
  it.each([false, true])(
    "deletes independent table/prose ranges with one undo, reverse=%s",
    (reverse) => {
      const initial = mixed(undefined, reverse);
      const spec = createSelectionEditTransaction(initial, "delete");
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        table.replace("ABCD", "AB").replace("EFGH", "GH") +
          "\n\n**IJ**<!---->*OP*",
      );
      expect(html(next.doc.toString())).toContain(
        "<strong>IJ</strong><!----><em>OP</em>",
      );
      expect(next.selection.mainIndex).toBe(1);
      restore(initial, next);
    },
  );
  it("types each payload into its own retained style", () => {
    const initial = mixed(undefined, true);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"]), Text.of(["Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      table.replace("ABCD", "ABX").replace("EFGH", "GH") +
        "\n\n**IJY**<!---->*OP*",
    );
    expect(
      next.doc.sliceString(
        next.selection.main.head - 1,
        next.selection.main.head,
      ),
    ).toBe("Y");
    restore(initial, next);
  });
  it("routes multiline table content and prose into cell breaks and paragraphs", () => {
    const initial = mixed(undefined, true);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X|Z", "Y"]), Text.of(["T", "U"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      table.replace("ABCD", "ABX\\|Z<br>Y").replace("EFGH", "GH") +
        "\n\n**IJT**\n\n**U**<!---->*OP*",
    );
    expect(html(next.doc.toString())).toContain("<strong>ABX|Z<br>Y</strong>");
    expect(html(next.doc.toString())).toContain(
      "<p><strong>U</strong><!----><em>OP</em></p>",
    );
    restore(initial, next);
  });
  it.each(["paragraph", "line"] as const)(
    "breaks table and prose selections with %s semantics",
    (kind) => {
      const initial = mixed();
      const spec =
        kind === "line"
          ? createSelectionLineBreakTransaction(initial)
          : createSelectionEditTransaction(initial, kind);
      expect(spec).not.toBeNull();
      const next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        table.replace("ABCD**", "AB**<br>").replace("EFGH", "GH") +
          "\n\n**IJ**" +
          (kind === "paragraph" ? "\n\n" : "\n") +
          "*OP*",
      );
      restore(initial, next);
    },
  );
  it("pastes Markdown separately into a cell and a prose block", () => {
    const initial = mixed();
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["[X|Z](new.md)", "Y"]), Text.of(["## pasted"])],
      "paste",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      table
        .replace("**ABCD**", "**AB**<!---->[X\\|Z](new.md)<br>Y")
        .replace("EFGH", "GH") + "\n\n**IJ**\n\n## pasted\n\n*OP*",
    );
    restore(initial, next);
  });
  it("keeps a parked caret inside the unselected part of a rewritten cell", () => {
    const text = table + "\n\nEnd";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("AB") + 1),
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
        ],
        0,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["P"]), Text.of(["X"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      table.replace("ABCD", "APBX").replace("EFGH", "GH") + "\n\nEnd",
    );
    expect(next.selection.mainIndex).toBe(0);
    expect(
      next.doc.sliceString(
        next.selection.main.head - 1,
        next.selection.main.head,
      ),
    ).toBe("P");
    restore(initial, next);
  });
  it("keeps a parked prose caret on its text while another prose range is balanced", () => {
    const text = table + "\n\n**IJKL**\n\n*MNOP*";
    const base = mixed(text);
    const initial = base.update({
      selection: EditorSelection.create(
        [
          base.selection.ranges[0]!,
          EditorSelection.cursor(text.indexOf("IJ") + 1),
          base.selection.ranges[1]!,
        ],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"]), Text.of(["P"]), Text.of(["Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      table.replace("ABCD", "ABX").replace("EFGH", "GH") +
        "\n\n**IPJY**<!---->*OP*",
    );
    expect(next.selection.mainIndex).toBe(1);
    restore(initial, next);
  });
  it("uses the actual Enter binding for a table/prose selection", () => {
    const initial = mixed();
    const next = press(initial, "Enter");
    expect(next.doc.toString()).toBe(
      table.replace("ABCD**", "AB**<br>").replace("EFGH", "GH") +
        "\n\n**IJ**\n\n*OP*",
    );
  });
  it.each(["Enter", "ShiftEnter"] as const)(
    "breaks a selected table and an ordinary prose caret through %s",
    (key) => {
      const text = table + "\n\n**IJKL**";
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.create(
          [
            EditorSelection.range(text.indexOf("GH"), text.indexOf("CD")),
            EditorSelection.cursor(text.indexOf("KL")),
          ],
          1,
        ),
      }).state;
      const next = press(initial, key);
      expect(next.doc.toString()).toBe(
        table.replace("ABCD**", "AB**<br>").replace("EFGH", "GH") +
          "\n\n" +
          (key === "Enter" ? "**IJ**\n\n**KL**" : "**IJ\nKL**"),
      );
      restore(initial, next);
    },
  );
  it.each(["Enter", "ShiftEnter"] as const)(
    "breaks an empty table caret and a prose selection through %s",
    (key) => {
      const text = table + "\n\n" + prose;
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.create(
          [
            EditorSelection.cursor(text.indexOf("CD")),
            EditorSelection.range(text.indexOf("KL"), text.indexOf("OP")),
          ],
          0,
        ),
      }).state;
      const next = press(initial, key);
      expect(next.doc.toString()).toBe(
        table.replace("ABCD", "AB**<br>**CD") +
          "\n\n**IJ**" +
          (key === "Enter" ? "\n\n" : "\n") +
          "*OP*",
      );
      restore(initial, next);
    },
  );
  it.each(["Backspace", "Delete"] as const)(
    "deletes a table selection and a prose character through %s",
    (key) => {
      const text = table + "\n\n**IJKL**";
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.create(
          [
            EditorSelection.range(text.indexOf("GH"), text.indexOf("CD")),
            EditorSelection.cursor(text.indexOf("IJ") + 1),
          ],
          1,
        ),
      }).state;
      const next = press(initial, key);
      expect(next.doc.toString()).toBe(
        table.replace("ABCD", "AB").replace("EFGH", "GH") +
          "\n\n" +
          (key === "Backspace" ? "**JKL**" : "**IKL**"),
      );
      restore(initial, next);
    },
  );
  it.each(["Backspace", "Delete"] as const)(
    "retains the unselected cell caret while deleting its character through %s",
    (key) => {
      const text = table + "\n\nEnd";
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.create(
          [
            EditorSelection.cursor(text.indexOf("AB") + 1),
            EditorSelection.range(text.indexOf("GH"), text.indexOf("CD")),
          ],
          0,
        ),
      }).state;
      const next = press(initial, key);
      expect(next.doc.toString()).toBe(
        table
          .replace("ABCD", key === "Backspace" ? "B" : "A")
          .replace("EFGH", "GH") + "\n\nEnd",
      );
      restore(initial, next);
    },
  );
  it("preserves a middle caret between two disjoint rewrites in one cell", () => {
    const text = "| H |\n| --- |\n| **ABCD** *EFGH* ~~IJKL~~ *MNOP* |";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("BC"), text.indexOf("BC") + 2),
          EditorSelection.cursor(text.indexOf("FG") + 1),
          EditorSelection.range(text.indexOf("KL"), text.indexOf("KL") + 2),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"]), Text.of(["P"]), Text.of(["Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "| H |\n| --- |\n| **AX**<!---->**D** *EFPGH* ~~IJY~~<!----> *MNOP* |",
    );
    expect(
      next.doc.sliceString(
        next.selection.main.head - 1,
        next.selection.main.head,
      ),
    ).toBe("P");
    restore(initial, next);
  });
  it("routes caret-only table code and prose multiline input without selecting existing text", () => {
    const text = table.replace("**ABCD**", "`ABCD`") + "\n\n**IJKL**";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("KL")),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X|Z", "Y"]), Text.of(["T", "U"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      table.replace("**ABCD**", "`ABX\\|Z`<br>`YCD`") +
        "\n\n**IJT**\n\n**UKL**",
    );
    expect(html(next.doc.toString())).toContain(
      "<code>ABX|Z</code><br><code>YCD</code>",
    );
    restore(initial, next);
  });
  it("keeps a final empty table code line styled while a shorter prose event stays parked", () => {
    const initial = mixed(table.replace("**ABCD**", "`ABCD`") + "\n\n" + prose);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X", "Y", ""]), Text.of(["T"])],
      "type",
    );
    expect(spec).not.toBeNull();
    let next = initial.update(spec!).state;
    const expected =
      table.replace("**ABCD**", "`ABX`<br>`Y`<br>").replace("EFGH", "GH") +
      "\n\n**IJT**<!---->*OP*";
    expect(next.doc.toString()).toBe(expected);
    const ranges = next.selection.ranges;
    next = next.update({
      changes: ranges.map((range) => ({ from: range.head, insert: "Q" })),
      selection: EditorSelection.create(
        ranges.map((range, id) => EditorSelection.cursor(range.head + 1 + id)),
        1,
      ),
      userEvent: "input.type",
    }).state;
    expect(next.doc.toString()).toBe(
      expected.replace("`Y`<br>", "`Y`<br>`Q`").replace("IJT", "IJTQ"),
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
    restore(initial, next);
  });
  it("routes a literal code caret and prose multiline input with safe closing fences", () => {
    const text = "```js\nABCD\n```\n\n**IJKL**";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("KL")),
        ],
        1,
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["", "```", "*X*"]), Text.of(["T", "U"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "````js\nAB\n```\n*X*CD\n````\n\n**IJT**\n\n**UKL**",
    );
    expect(html(next.doc.toString())).toContain(
      '<pre><code class="language-js">AB\n```\n*X*CD\n</code></pre>',
    );
    restore(initial, next);
  });
  it("keeps a selected table independent from a collapsed heading join", () => {
    const text = table + "\n\n## **IJ** ##\n\n*KL*";
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
          EditorSelection.cursor(text.indexOf("KL")),
        ],
        1,
      ),
    }).state;
    const next = press(initial, "Backspace");
    expect(next.doc.toString()).toBe(
      table.replace("ABCD", "AB").replace("EFGH", "GH") +
        "\n\n## **IJ**<!---->*KL*",
    );
    restore(initial, next);
  });
  it.each([
    ["AB```", "AB\n```", 2],
    ["```CD", "```\nCD", 3],
    ["~~~CD", "~~~\nCD", 3],
  ])(
    "stabilizes a closing run formed from old text by only a newline: %s",
    (body, expected, offset) => {
      const marker = body.startsWith("~") ? "~~~" : "```";
      const text = `${marker}js\n${body}\n${marker}`;
      const state = createSourceEditorState({ text, mode: "hybrid" });
      const at = text.indexOf(body) + offset;
      const changes = stabilizeInsertedCodeFences(
        state,
        state.changes({ from: at, insert: "\n" }),
      );
      const next = state.update({ changes }).state;
      expect(next.doc.toString()).toBe(
        `${marker + marker[0]}js\n${expected}\n${marker + marker[0]}`,
      );
      expect(html(next.doc.toString())).toContain(expected + "\n</code></pre>");
    },
  );
});
