import { undo } from "@codemirror/commands";
import { EditorSelection, type Transaction } from "@codemirror/state";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createParagraphBreakTransaction,
  createSelectionEditTransaction,
} from "./block-editing.js";

function selected(text: string, from: number, to: number, backward = false) {
  return createSourceEditorState({ text }).update({
    selection: EditorSelection.range(
      backward ? to : from,
      backward ? from : to,
    ),
  }).state;
}
const html = (text: string) =>
  marked
    .parse(text, { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
const middleBlocks = [
  "",
  "| A |\n| --- |\n| B |",
  "```js\nselected code\n```",
  "$$\nx+y\n$$",
  "---",
  "<div>selected HTML</div>",
];

describe("retained selection ends", () => {
  it.each(middleBlocks)(
    "keeps styled ends when paragraph replacement removes a complete middle block: %s",
    (middle) => {
      const text = "**ABCD**\n\n" + (middle ? middle + "\n\n" : "") + "*EFGH*";
      const state = selected(
        text,
        text.indexOf("CD"),
        text.indexOf("GH"),
        true,
      );
      const next = state.update(createParagraphBreakTransaction(state)!).state;
      expect(html(next.doc.toString())).toBe(
        "<p><strong>AB</strong></p>\n<p><em>GH</em></p>",
      );
      expect(
        next.doc.sliceString(
          next.selection.main.head - 2,
          next.selection.main.head,
        ),
      ).toBe("\n\n");
    },
  );
  it.each(middleBlocks)(
    "deletes complete middle blocks and retains each end's formatting: %s",
    (middle) => {
      const text = "**ABCD**\n\n" + (middle ? middle + "\n\n" : "") + "*EFGH*";
      const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
      const next = state.update(
        createSelectionEditTransaction(state, "delete")!,
      ).state;
      expect(html(next.doc.toString())).toBe(
        "<p><strong>AB</strong><em>GH</em></p>",
      );
      expect(
        next.doc.sliceString(
          next.selection.main.head - 2,
          next.selection.main.head,
        ),
      ).toBe("AB");
      const typed = next.update({
        changes: { from: next.selection.main.head, insert: "X" },
      }).state;
      expect(html(typed.doc.toString())).toBe(
        "<p><strong>ABX</strong><em>GH</em></p>",
      );
    },
  );
  it("preserves both link targets and untouched shared definitions", () => {
    const text =
      "[ABCD][]\n\nselected\n\n[EFGH][id]\n\n[ABCD]: one.md\n[id]: two.md";
    for (const kind of ["paragraph", "delete"] as const) {
      const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
      const next = state.update(
        createSelectionEditTransaction(state, kind)!,
      ).state;
      expect(html(next.doc.toString())).toContain('<a href="one.md">AB</a>');
      expect(html(next.doc.toString())).toContain('<a href="two.md">GH</a>');
      expect(next.doc.toString().endsWith("[ABCD]: one.md\n[id]: two.md")).toBe(
        true,
      );
    }
  });
  it.each(["**ABCD**", "*ABCD*", "~~ABCD~~", "`ABCD`"])(
    "deletes a selected styled substring rather than its remaining marks: %s",
    (text) => {
      const state = selected(text, text.indexOf("BC"), text.indexOf("D"));
      const next = state.update(
        createSelectionEditTransaction(state, "delete")!,
      ).state;
      expect(html(next.doc.toString()).replace(/<[^>]*>/gu, "")).toBe("AD");
      expect(next.selection.main.empty).toBe(true);
    },
  );
  it.each([
    "**ABCD**",
    "ABCD\n---",
    "## ABCD ##",
    "```\nABCD\n```",
    "| A |\n| --- |\n| B |",
    "$$\nx+y\n$$",
  ])(
    "removes a fully selected block without a syntax remainder: %s",
    (text) => {
      const state = selected(text, 0, text.length);
      const next = state.update(
        createSelectionEditTransaction(state, "delete")!,
      ).state;
      expect(next.doc.length).toBe(0);
      expect(next.selection.main.head).toBe(0);
    },
  );
  it("keeps a Setext heading's level when deleting into following prose", () => {
    const text = "**ABCD**\n---\n\n*EFGH*";
    const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    const next = state.update(
      createSelectionEditTransaction(state, "delete")!,
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<h2><strong>AB</strong><em>GH</em></h2>",
    );
    expect(
      next.doc.sliceString(
        next.selection.main.head - 2,
        next.selection.main.head,
      ),
    ).toBe("AB");
  });
  it.each(["**ABCD**", "*ABCD*", "~~ABCD~~", "`ABCD`"])(
    "leaves no empty format or comment when deleting the entire visible run: %s",
    (text) => {
      const state = selected(text, text.indexOf("A"), text.indexOf("D") + 1);
      const next = state.update(
        createSelectionEditTransaction(state, "delete")!,
      ).state;
      expect(next.doc.toString()).toBe("");
    },
  );
  it("joins ordinary text without introducing a delimiter boundary", () => {
    const state = selected("AB\n\nCD", 1, 5);
    const next = state.update(
      createSelectionEditTransaction(state, "delete")!,
    ).state;
    expect(next.doc.toString()).toBe("AD");
  });
  it("starts an unchecked task after replacing across task items", () => {
    const text = "- [x] **ABCD**\n- [ ] *EFGH*";
    const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    const next = state.update(
      createSelectionEditTransaction(state, "paragraph")!,
    ).state;
    expect(next.doc.toString()).toBe("- [x] **AB**\n- [ ] *GH*");
  });
  it("keeps the first checkbox and both styles after deleting across tasks", () => {
    const text = "- [x] **ABCD**\n- [ ] *EFGH*";
    const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
    const next = state.update(
      createSelectionEditTransaction(state, "delete")!,
    ).state;
    expect(next.doc.toString()).toBe("- [x] **AB**<!---->*GH*");
  });
  it("keeps a writable position after clearing the visible text of a task", () => {
    const text = "- [x] **ABCD**";
    const state = selected(text, text.indexOf("A"), text.indexOf("D") + 1);
    const next = state.update(
      createSelectionEditTransaction(state, "delete")!,
    ).state;
    const typed = next.update({
      changes: { from: next.selection.main.head, insert: "X" },
    }).state;
    expect(typed.doc.toString()).toBe("- [x] X");
  });
  it("protects a partially selected task formula", () => {
    const text = "- [x] $ABCD$\n- EF";
    expect(
      createSelectionEditTransaction(
        selected(text, text.indexOf("CD"), text.length),
        "delete",
      ),
    ).toBeNull();
  });
  it.each([
    "- **ABCD**\n- *EFGH*",
    "> **ABCD**\n\n> *EFGH*",
    "1. **ABCD**\n2. *EFGH*",
  ])(
    "retains list/quote structure when replacing multiple paragraphs: %s",
    (text) => {
      for (const kind of ["paragraph", "delete"] as const) {
        const state = selected(text, text.indexOf("CD"), text.indexOf("GH"));
        const next = state.update(
          createSelectionEditTransaction(state, kind)!,
        ).state;
        const result = html(next.doc.toString());
        expect(result).toContain("<strong>AB</strong>");
        expect(result).toContain("<em>GH</em>");
        expect(result).toContain(
          text.startsWith(">")
            ? "<blockquote>"
            : text.startsWith("1")
              ? "<ol>"
              : "<ul>",
        );
        if (kind === "paragraph" && text.startsWith("1"))
          expect(next.doc.toString()).toContain("\n2. ");
      }
    },
  );
  it("retains main selection and independent undo for disjoint replacements", () => {
    const text = "**ABCD**\n\n*EFGH*\n\n**IJKL**\n\n*MNOP*";
    let state = createSourceEditorState({ text }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(4, text.indexOf("GH")),
          EditorSelection.range(text.indexOf("KL"), text.indexOf("OP")),
        ],
        1,
      ),
    }).state;
    state = state.update(
      createSelectionEditTransaction(state, "delete")!,
    ).state;
    expect(state.selection.mainIndex).toBe(1);
    expect(state.selection.ranges).toHaveLength(2);
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(text);
    expect(state.selection.mainIndex).toBe(1);
  });
  it("preserves CRLF and full Unicode characters", () => {
    const text = "**甲🙂乙**\r\n\r\n*丙🙂丁*";
    const state = createSourceEditorState({
      text,
      lineSeparator: "\r\n",
    }).update({ selection: EditorSelection.range(5, 12) }).state;
    const next = state.update(
      createSelectionEditTransaction(state, "paragraph")!,
    ).state;
    expect(next.lineBreak).toBe("\r\n");
    expect(next.sliceDoc()).not.toMatch(/(?<!\r)\n/u);
    expect(next.doc.toString()).not.toMatch(
      /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u,
    );
  });
  it("retains partial code while leaving inline mathematical endpoints to syntax editing", () => {
    const code = "```\nABCD\n```\n\nEF";
    const codeState = selected(code, code.indexOf("CD"), code.length - 1);
    const codeSpec = createSelectionEditTransaction(codeState, "delete");
    expect(codeSpec).not.toBeNull();
    expect(codeState.update(codeSpec!).state.doc.toString()).toBe(
      "```\nAB\n```\n\nF",
    );
    for (const text of ["$ABCD$\n\nEF"]) {
      expect(
        createSelectionEditTransaction(
          selected(text, text.indexOf("CD"), text.length - 1),
          "delete",
        ),
      ).toBeNull();
    }
    const state = createSourceEditorState({
      text: "AB\n\nCD",
      readOnly: true,
    }).update({ selection: EditorSelection.range(1, 5) }).state;
    expect(createSelectionEditTransaction(state, "delete")).toBeNull();
  });
});
