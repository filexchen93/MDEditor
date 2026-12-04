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
import { getMarkdownFormattingContext } from "./formatting-context.js";
function selected(text: string, backward = false) {
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(
      text.indexOf(backward ? "GH" : "CD"),
      text.indexOf(backward ? "CD" : "GH"),
    ),
  }).state;
}
const html = (text: string) => marked.parse(text, { async: false }).trim();
describe("structural selection endpoints", () => {
  it.each([
    ["```js\nABCD\n```\n\n*EFGH*", "```js\nAB\n```\n\n*GH*"],
    ["**ABCD**\n\n```js\nEFGH\n```", "**AB**\n\n```js\nGH\n```"],
    [
      "```js\nABCD\n```\n\n```py\nEFGH\n```",
      "```js\nAB\n```\n\n```py\nGH\n```",
    ],
    ["$$\nABCD\n$$\n\n*EFGH*", "$$\nAB\n$$\n\n*GH*"],
    ["**ABCD**\n\n$$\nEFGH\n$$", "**AB**\n\n$$\nGH\n$$"],
    [
      "| H | K |\n| :--- | ---: |\n| **ABCD** | selected |\n\n*EFGH*",
      "| H | K |\n| :--- | ---: |\n| **AB** |  |\n\n*GH*",
    ],
    [
      "**ABCD**\n\n| H | K |\n| :--- | ---: |\n| selected | *EFGH* |\n| keep | row |",
      "**AB**\n\n|  |  |\n| :--- | ---: |\n|  | *GH* |\n| keep | row |",
    ],
  ])(
    "deletes a cross-block range and retains valid fragments: %s",
    (text, expected) => {
      for (const backward of [false, true]) {
        const initial = selected(text, backward);
        const transaction = createSelectionEditTransaction(initial, "delete");
        expect(transaction).not.toBeNull();
        let next = initial.update(transaction!).state;
        expect(next.doc.toString()).toBe(expected);
        if (!text.includes("$$"))
          expect(html(next.doc.toString())).toBe(html(expected));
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
    ["```js\nABCD\n```\n\n*EFGH*", "```js\nABX\n```\n\n*GH*"],
    ["**ABCD**\n\n```js\nEFGH\n```", "**ABX**\n\n```js\nGH\n```"],
    [
      "| H | K |\n| :--- | ---: |\n| **ABCD** | selected |\n\n*EFGH*",
      "| H | K |\n| :--- | ---: |\n| **ABX** |  |\n\n*GH*",
    ],
  ])("typing uses the retained starting context: %s", (text, expected) => {
    const initial = selected(text);
    const transaction = createSelectionInputTransaction(
      initial,
      [Text.of(["X"])],
      "type",
    );
    expect(transaction).not.toBeNull();
    expect(initial.update(transaction!).state.doc.toString()).toBe(expected);
  });
  it.each([
    ["```js\nABCD\n```\n\n*EFGH*", "```js\nABX\nY\n```\n\n*GH*"],
    ["$$\nABCD\n$$\n\n*EFGH*", "$$\nABX\nY\n$$\n\n*GH*"],
    [
      "| H | K |\n| :--- | ---: |\n| **ABCD** | selected |\n\n*EFGH*",
      "| H | K |\n| :--- | ---: |\n| **ABX<br>Y** |  |\n\n*GH*",
    ],
  ])(
    "multiline input keeps the starting literal or cell context: %s",
    (text, expected) => {
      const initial = selected(text);
      const spec = createSelectionInputTransaction(
        initial,
        [Text.of(["X", "Y"])],
        "type",
      );
      expect(spec).not.toBeNull();
      expect(initial.update(spec!).state.doc.toString()).toBe(expected);
    },
  );
  it.each(["paragraph", "line"] as const)(
    "a selected %s break stays within retained code",
    (kind) => {
      const text = "```js\nABCD\n```\n\n*EFGH*";
      const initial = selected(text);
      const spec = createSelectionEditTransaction(initial, kind);
      expect(spec).not.toBeNull();
      expect(initial.update(spec!).state.doc.toString()).toBe(
        "```js\nAB\n\n```\n\n*GH*",
      );
    },
  );
  it("indented code keeps its literal prefix and prose suffix", () => {
    const text = "    ABCD\n\n*EFGH*";
    const initial = selected(text);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"])],
      "type",
    );
    expect(spec).not.toBeNull();
    expect(initial.update(spec!).state.doc.toString()).toBe("    ABX\n\n*GH*");
  });
  it("right-hand indented code keeps its indentation", () => {
    const text = "**ABCD**\n\n    EFGH\n    keep";
    const initial = selected(text);
    const spec = createSelectionEditTransaction(initial, "delete");
    expect(spec).not.toBeNull();
    expect(initial.update(spec!).state.doc.toString()).toBe(
      "**AB**\n\n    GH\n    keep",
    );
  });
  it("selected tables retain partial link targets and shared definitions", () => {
    const text =
      '| H | K |\n| :--- | ---: |\n| [**ABCD**][id] | selected |\n\n*EFGH*\n\n[id]: one.md "title"';
    const initial = selected(text);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(html(next.doc.toString())).toContain(
      '<a href="one.md" title="title"><strong>ABX</strong></a>',
    );
    expect(next.doc.toString()).toContain('[id]: one.md "title"');
  });
  it("continues multiline input inside the retained inline table link", () => {
    const text =
      '| H | K |\n| :--- | ---: |\n| [**ABCD**](one.md "title") | selected |\n\n*EFGH*';
    const initial = selected(text, true);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["X|Z", "Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      '| H | K |\n| :--- | ---: |\n| [**ABX\\|Z<br>Y**](one.md "title") |  |\n\n*GH*',
    );
    expect(html(next.doc.toString())).toContain(
      '<a href="one.md" title="title"><strong>ABX|Z<br>Y</strong></a>',
    );
    const continued = next.update({
      changes: { from: next.selection.main.head, insert: "Q" },
      selection: EditorSelection.cursor(next.selection.main.head + 1),
      userEvent: "input.type",
    }).state;
    expect(continued.doc.toString()).toBe(
      '| H | K |\n| :--- | ---: |\n| [**ABX\\|Z<br>YQ**](one.md "title") |  |\n\n*GH*',
    );
  });
  it("removing to the last block end adds no trailing blank paragraphs", () => {
    const text = "```js\nABCD\n```\n\n*EFGH*";
    const initial = selected(text).update({
      selection: EditorSelection.range(text.indexOf("CD"), text.length),
    }).state;
    const spec = createSelectionEditTransaction(initial, "delete");
    expect(spec).not.toBeNull();
    expect(initial.update(spec!).state.doc.toString()).toBe("```js\nAB\n```");
  });
  it.each(["type", "paste"] as const)(
    "%s preserves literal closing fences, cursor and a single undo",
    (kind) => {
      const text = "```js\nABCD\n```\n\n*EFGH*";
      const initial = selected(text, true);
      const payload = "\n```\n*X* | Y";
      const spec = createSelectionInputTransaction(
        initial,
        [Text.of(payload.split("\n"))],
        kind,
      );
      expect(spec).not.toBeNull();
      let next = initial.update(spec!).state;
      expect(next.doc.toString()).toBe(
        "````js\nAB\n```\n*X* | Y\n````\n\n*GH*",
      );
      expect(html(next.doc.toString())).toBe(
        '<pre><code class="language-js">AB\n```\n*X* | Y\n</code></pre>\n<p><em>GH</em></p>',
      );
      expect(next.selection.main.head).toBe(
        next.doc.toString().indexOf("Y") + 1,
      );
      expect(getMarkdownFormattingContext(next).active).toMatchObject({
        italic: false,
        bold: false,
        codeBlock: true,
      });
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
    },
  );
  it("grows tilde fences and keeps a second code language", () => {
    const text = "~~~js\nABCD\n~~~\n\n```py\nEFGH\n```";
    const initial = selected(text);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["", "~~~~", "Y"])],
      "paste",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "~~~~~js\nAB\n~~~~\nY\n~~~~~\n\n```py\nGH\n```",
    );
    expect(html(next.doc.toString())).toContain(
      '<pre><code class="language-py">GH\n</code></pre>',
    );
  });
  it("pastes Markdown into a retained table cell without adding rows or columns", () => {
    const text =
      "| H | K |\n| :--- | ---: |\n| **ABCD** | selected |\n\n*EFGH*";
    const initial = selected(text);
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["**X|Z**", "Y"])],
      "paste",
    );
    expect(spec).not.toBeNull();
    const next = initial.update(spec!).state;
    expect(next.doc.toString()).toBe(
      "| H | K |\n| :--- | ---: |\n| **AB**<!---->**X\\|Z**<br>Y |  |\n\n*GH*",
    );
    expect(html(next.doc.toString())).toContain(
      '<td align="left"><strong>AB</strong><!----><strong>X|Z</strong><br>Y</td>',
    );
    expect(html(next.doc.toString()).match(/<td/gu) ?? []).toHaveLength(2);
  });
  it("clips a selected header without resurrecting body rows", () => {
    const text =
      "| **ABCD** | K |\n| :--- | ---: |\n| selected | row |\n\n*EFGH*";
    const initial = selected(text);
    const spec = createSelectionEditTransaction(initial, "delete");
    expect(spec).not.toBeNull();
    expect(initial.update(spec!).state.doc.toString()).toBe(
      "| **AB** |  |\n| :--- | ---: |\n\n*GH*",
    );
  });
  it.each(["delete", "line"] as const)(
    "handles disjoint raw endpoint %s ranges and retains the main selection",
    (kind) => {
      const text = "```js\nABCD\n```\n\n*EFGH*\n\n~~~py\nIJKL\n~~~\n\n**MNOP**";
      const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
        selection: EditorSelection.create(
          [
            EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
            EditorSelection.range(text.indexOf("OP"), text.indexOf("KL")),
          ],
          1,
        ),
      }).state;
      const spec =
        kind === "line"
          ? createSelectionLineBreakTransaction(initial)
          : createSelectionEditTransaction(initial, kind);
      expect(spec).not.toBeNull();
      let next = initial.update(spec!).state;
      const extra = kind === "line" ? "\n" : "";
      expect(next.doc.toString()).toBe(
        `\x60\x60\x60js\nAB${extra}\n\x60\x60\x60\n\n*GH*\n\n~~~py\nIJ${extra}\n~~~\n\n**OP**`,
      );
      expect(next.selection.ranges).toHaveLength(2);
      expect(next.selection.mainIndex).toBe(1);
      expect(
        next.doc.sliceString(
          next.selection.main.head - 2,
          next.selection.main.head,
        ),
      ).toBe(kind === "line" ? "J\n" : "IJ");
      expect(
        undo({
          state: next,
          dispatch(tx) {
            next = tx.state;
          },
        }),
      ).toBe(true);
      expect(next.selection.eq(initial.selection)).toBe(true);
      expect(next.doc.toString()).toBe(text);
    },
  );
  it("retains Unicode and CRLF through literal input and undo", () => {
    const text = "```js\r\n甲🙂CD\r\n```\r\n\r\n*EFGH乙*";
    const base = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    });
    const source = base.doc.toString();
    const initial = base.update({
      selection: EditorSelection.range(
        source.indexOf("GH"),
        source.indexOf("CD"),
      ),
    }).state;
    const spec = createSelectionInputTransaction(
      initial,
      [Text.of(["*新🙂*", "Y"])],
      "type",
    );
    expect(spec).not.toBeNull();
    let next = initial.update(spec!).state;
    expect(next.sliceDoc()).toBe(
      "```js\r\n甲🙂*新🙂*\r\nY\r\n```\r\n\r\n*GH乙*",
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
  });
});
