import {
  EditorSelection,
  type EditorState,
  type Transaction,
} from "@codemirror/state";
import { undo } from "@codemirror/commands";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createAdjacentParagraphTransaction,
  createBlockBoundaryNavigation,
  createParagraphBreakTransaction,
} from "./block-editing.js";

function caret(text: string, at = text.length) {
  return createSourceEditorState({ text }).update({
    selection: EditorSelection.cursor(at),
  }).state;
}
function html(state: EditorState) {
  return marked
    .parse(state.doc.toString(), { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
}

describe("paragraph and block editing", () => {
  it.each([0, 1, 2])("creates a paragraph at a plain-text caret %s", (at) => {
    const state = caret("AB", at);
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(next.doc.toString()).toBe(
      "AB".slice(0, at) + "\n\n" + "AB".slice(at),
    );
    expect(next.selection.main.head).toBe(at + 2);
  });
  it.each([
    ["**", "strong"],
    ["*", "em"],
    ["~~", "del"],
    ["`", "code"],
  ])("retains both halves of %s through a paragraph split", (mark, tag) => {
    const state = caret(`${mark}ABCD${mark}`, mark.length + 2);
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe(
      `<p><${tag}>AB</${tag}></p>\n<p><${tag}>CD</${tag}></p>`,
    );
    expect(
      next.doc.sliceString(
        next.selection.main.head - 2,
        next.selection.main.head,
      ),
    ).toBe("\n\n");
  });
  it("preserves nested styles, headings and a separate existing link", () => {
    const text = "## [link](target.md) ***ABCD***";
    const state = caret(text, text.indexOf("CD"));
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe(
      '<h2><a href="target.md">link</a> <em><strong>AB</strong></em></h2>\n<p><em><strong>CD</strong></em></p>',
    );
  });
  it("replaces a backward selection and preserves Unicode and CRLF serialization", () => {
    const state = createSourceEditorState({
      text: "**甲🙂乙**\r\n\r\nend",
      lineSeparator: "\r\n",
    }).update({
      selection: EditorSelection.range(5, 3),
    }).state;
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(next.sliceDoc()).toBe("**甲**\r\n\r\n**乙**\r\n\r\nend");
    expect(next.selection.main.empty).toBe(true);
    expect(next.lineBreak).toBe("\r\n");
  });
  it("maps independent caret breaks in one styled run", () => {
    const state = caret("**ABCDEF**").update({
      selection: EditorSelection.create(
        [EditorSelection.cursor(4), EditorSelection.cursor(6)],
        1,
      ),
    }).state;
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe(
      "<p><strong>AB</strong></p>\n<p><strong>CD</strong></p>\n<p><strong>EF</strong></p>",
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(
      next.selection.ranges.every(
        (range) => next.doc.sliceString(range.head - 2, range.head) === "\n\n",
      ),
    ).toBe(true);
  });
  it.each(["- AB", "> AB", "```\nAB\n```", "$AB$", "[A](AB)"])(
    "leaves structural or protected Enter to its existing command: %s",
    (text) => {
      expect(
        createParagraphBreakTransaction(caret(text, text.indexOf("B"))),
      ).toBeNull();
    },
  );
  it("undoes a paragraph split independently from earlier typing", () => {
    let state = caret("**ABCD**", 4);
    state = state.update(createParagraphBreakTransaction(state)!).state;
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe("**ABCD**");
    expect(state.selection.main.head).toBe(4);
  });
  it.each([
    '[**ABCD**](target.md "title")',
    "[ABCD][id]\n\n[id]: target.md",
    "[ABCD][]\n\n[ABCD]: target.md",
    "[ABCD]\n\n[ABCD]: target.md",
  ])(
    "splits a link label without changing its destination or shared definition: %s",
    (text) => {
      const state = caret(text, text.indexOf("CD"));
      const next = state.update(createParagraphBreakTransaction(state)!).state;
      const result = html(next);
      expect(result.match(/href="target.md"/gu)).toHaveLength(2);
      expect(result).toMatch(
        /<p><a [^>]+>(?:<strong>)?AB(?:<\/strong>)?<\/a><\/p>\n<p><a [^>]+>(?:<strong>)?CD(?:<\/strong>)?<\/a><\/p>/u,
      );
      if (text.includes("\n\n"))
        expect(
          next.doc.toString().endsWith(text.slice(text.indexOf("\n\n"))),
        ).toBe(true);
      const typed = next.update({
        changes: { from: next.selection.main.head, insert: "X" },
      }).state;
      expect(html(typed)).toContain('<p>X<a href="target.md"');
    },
  );
  it.each([3, 7])("avoids empty links at the visible label edge %s", (at) => {
    const state = caret("[**ABCD**](target.md)", at);
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe(
      '<p><a href="target.md"><strong>ABCD</strong></a></p>',
    );
    expect(next.doc.toString()).toBe(
      at === 3 ? "\n\n[**ABCD**](target.md)" : "[**ABCD**](target.md)\n\n",
    );
  });
  it("splits several labels with collapsed references independently", () => {
    const text = "[ABCD][] [EFGH][]\n\n[ABCD]: one.md\n[EFGH]: two.md";
    const state = caret(text).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next).match(/href="one.md"/gu)).toHaveLength(2);
    expect(html(next).match(/href="two.md"/gu)).toHaveLength(2);
    expect(next.selection.mainIndex).toBe(1);
    expect(
      next.selection.ranges.every(
        (range) => next.doc.sliceString(range.head - 2, range.head) === "\n\n",
      ),
    ).toBe(true);
  });
  const table = "| A |\n| --- |\n| B |";
  it.each(["ABCD\n===", "ABCD\n---"])(
    "starts body prose after a Setext title: %s",
    (text) => {
      const state = caret(text, 4);
      const next = state.update(createParagraphBreakTransaction(state)!).state;
      expect(next.doc.toString()).toBe(text + "\n\n");
      expect(next.selection.main.head).toBe(text.length + 2);
    },
  );
  it("retains a Setext title and styled body after splitting the heading text", () => {
    const text = "**ABCD**\n---";
    const state = caret(text, 4);
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe(
      "<h2><strong>AB</strong></h2>\n<p><strong>CD</strong></p>",
    );
  });
  it("retains both destinations when splitting a linked Setext title", () => {
    const text = "[ABCD][]\n===\n\n[ABCD]: target.md";
    const state = caret(text, 3);
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe(
      '<h1><a href="target.md">AB</a></h1>\n<p><a href="target.md">CD</a></p>',
    );
  });
  it.each(["**ABCD**\n---", "[**ABCD**](target.md)\n==="])(
    "keeps the complete Setext title when breaking at its visible edges: %s",
    (text) => {
      for (const at of [text.indexOf("AB"), text.indexOf("CD") + 2]) {
        const state = caret(text, at);
        const next = state.update(
          createParagraphBreakTransaction(state)!,
        ).state;
        expect(next.doc.toString()).toBe(
          at === text.indexOf("AB") ? "\n\n" + text : text + "\n\n",
        );
        expect(html(next)).toBe(html(state));
      }
    },
  );
  it("keeps a Setext title on the right after replacing its visible prefix", () => {
    const state = caret("**ABCD**\n---").update({
      selection: EditorSelection.range(4, 2),
    }).state;
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe("<h2><strong>CD</strong></h2>");
    expect(next.doc.toString()).toBe("\n\n**CD**\n---");
  });
  it("removes the underline when replacing the entire visible Setext title", () => {
    const state = caret("[**ABCD**](target.md)\n===").update({
      selection: EditorSelection.range(7, 3),
    }).state;
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(next.doc.toString()).toBe("\n\n");
    expect(html(next)).toBe("");
  });
  it("keeps an ATX closing marker with the title at its visible end", () => {
    const text = "## **AB** ##";
    const state = caret(text, text.indexOf("AB") + 2);
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(next.doc.toString()).toBe(text + "\n\n");
    expect(next.selection.main.head).toBe(text.length + 2);
  });
  it("splits a multiline Setext title without moving its remaining text into the heading", () => {
    const state = caret("AB\nCD\n---", 2);
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(html(next)).toBe("<h2>AB</h2>\n<p>CD</p>");
  });
  it("keeps CRLF and the full shared reference while splitting a Unicode label", () => {
    const text = "[甲🙂乙][]\r\n\r\n[甲🙂乙]: target.md";
    const state = createSourceEditorState({
      text,
      lineSeparator: "\r\n",
    }).update({
      selection: EditorSelection.cursor(4),
    }).state;
    const next = state.update(createParagraphBreakTransaction(state)!).state;
    expect(next.sliceDoc()).toBe(
      "[甲🙂][甲🙂乙]\r\n\r\n[乙][甲🙂乙]\r\n\r\n[甲🙂乙]: target.md",
    );
  });
  it.each([-1, 1] as const)(
    "creates a paragraph at document boundary %s",
    (direction) => {
      const state = caret(table);
      const next = state.update(
        createAdjacentParagraphTransaction(state, 0, table.length, direction)!,
      ).state;
      expect(next.doc.toString()).toBe(
        direction < 0 ? "\n\n" + table : table + "\n\n",
      );
      expect(next.selection.main.head).toBe(
        direction < 0 ? 0 : table.length + 2,
      );
      const reused = next.update(
        createAdjacentParagraphTransaction(
          next,
          direction < 0 ? 2 : 0,
          direction < 0 ? table.length + 2 : table.length,
          direction,
        )!,
      ).state;
      expect(reused.doc.toString()).toBe(next.doc.toString());
    },
  );
  it("keeps surrounding blocks separate when inserting either adjacent paragraph", () => {
    const text = "before\n\n" + table + "\n\nafter";
    for (const direction of [-1, 1] as const) {
      let state = caret(text);
      state = state.update(
        createAdjacentParagraphTransaction(
          state,
          8,
          8 + table.length,
          direction,
        )!,
      ).state;
      state = state.update({
        changes: { from: state.selection.main.head, insert: "X" },
      }).state;
      expect(html(state)).toContain("<p>before</p>");
      expect(html(state)).toContain("<p>X</p>");
      expect(html(state)).toContain("<p>after</p>");
      expect(html(state)).toContain("<td>B</td>");
    }
  });
  it("inserts a paragraph after the table within its containing list", () => {
    const text = "- intro\n\n  | A |\n  | --- |\n  | B |";
    const from = text.indexOf("| A |");
    const state = caret(text);
    const next = state.update(
      createAdjacentParagraphTransaction(state, from, text.length, 1)!,
    ).state;
    expect(next.doc.toString()).toBe(text + "\n\n  ");
    expect(next.selection.main.head).toBe(text.length + 4);
    const written = next.update(next.replaceSelection("X")).state;
    expect(html(written)).toContain("<p>X</p>\n</li>");
  });
  it("navigates to existing neighbours without rewriting source", () => {
    const text = "before\n\n" + table + "\n\nafter";
    const state = caret(text);
    for (const direction of [-1, 1] as const) {
      const next = state.update(
        createBlockBoundaryNavigation(state, 8, 8 + table.length, direction)!,
      ).state;
      expect(next.doc.toString()).toBe(text);
      expect(next.selection.main.head).toBe(
        direction < 0 ? 6 : text.indexOf("after"),
      );
    }
  });
  it("does not mutate a read-only document", () => {
    const state = createSourceEditorState({ text: table, readOnly: true });
    expect(createParagraphBreakTransaction(state)).toBeNull();
    expect(
      createAdjacentParagraphTransaction(state, 0, table.length, 1),
    ).toBeNull();
  });
  it.each([
    "## AB ##",
    "**AB**",
    "[AB](target)",
    "```js\nAB\n```",
    "$$\nAB\n$$",
  ])("navigates to the content rather than the markers of %s", (neighbour) => {
    for (const direction of [-1, 1] as const) {
      const text =
        direction < 0 ? neighbour + "\n\n" + table : table + "\n\n" + neighbour;
      const state = caret(text);
      const from = text.indexOf(table);
      const next = state.update(
        createBlockBoundaryNavigation(
          state,
          from,
          from + table.length,
          direction,
        )!,
      ).state;
      expect(next.selection.main.head).toBe(
        text.indexOf("AB") + (direction < 0 ? 2 : 0),
      );
      expect(next.doc.toString()).toBe(text);
    }
  });
});
