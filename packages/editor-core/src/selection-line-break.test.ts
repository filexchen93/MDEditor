import { insertNewlineAndIndent, undo } from "@codemirror/commands";
import {
  EditorSelection,
  Transaction,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionLineBreakTransaction } from "./block-editing.js";

function selected(text: string, backward = false) {
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(
      backward ? text.indexOf("GH") : text.indexOf("CD"),
      backward ? text.indexOf("CD") : text.indexOf("GH"),
    ),
  }).state;
}
function shift(state: EditorState, composing = false) {
  let next = state;
  const command =
    state
      .facet(keymap)
      .flat()
      .find((binding) => binding.key === "Enter" && binding.shift)?.shift ??
    insertNewlineAndIndent;
  const handled = command({
    state,
    composing,
    dispatch(transaction: Transaction | TransactionSpec) {
      next =
        transaction instanceof Transaction
          ? transaction.state
          : next.update(transaction).state;
    },
  } as unknown as EditorView);
  return { state: next, handled };
}
const html = (text: string) => marked.parse(text, { async: false }).trim();
const middleBlocks = [
  "",
  "| A |\n| --- |\n| B |",
  "```js\nselected code\n```",
  "$$\nx+y\n$$",
  "---",
  "<div>selected HTML</div>",
];

describe("selected line breaks through the hybrid Shift Enter command", () => {
  it.each(["$ABCD$\n\n*EFGH*", "[AB](one-CD.md)\n\n*EFGH*"])(
    "does not balance partially selected raw syntax as prose: %s",
    (text) => {
      expect(createSelectionLineBreakTransaction(selected(text))).toBeNull();
    },
  );
  it.each([
    ["```js\nABCD\n```\n\n*EFGH*", "```js\nAB\n\n```\n\n*GH*"],
    [
      "| A |\n| --- |\n| ABCD |\n\n*EFGH*",
      "| A |\n| --- |\n| AB<br> |\n\n*GH*",
    ],
  ])(
    "retains raw endpoint structure through Shift Enter: %s",
    (text, expected) => {
      const result = shift(selected(text));
      expect(result.handled).toBe(true);
      expect(result.state.doc.toString()).toBe(expected);
      expect(html(expected)).toContain(
        text.startsWith("|")
          ? "<td>AB<br></td>"
          : '<pre><code class="language-js">AB\n</code></pre>',
      );
    },
  );
  it.each(middleBlocks)(
    "retains both styled ends around a selected middle block: %s",
    (middle) => {
      const text = "**ABCD**\n\n" + (middle ? middle + "\n\n" : "") + "*EFGH*";
      const result = shift(selected(text, true));
      expect(result.handled).toBe(true);
      expect(result.state.doc.toString()).toBe("**AB**\n*GH*");
      expect(html(result.state.doc.toString())).toBe(
        "<p><strong>AB</strong>\n<em>GH</em></p>",
      );
      expect(result.state.selection.main.head).toBe("**AB**\n".length);
    },
  );
  it.each(["**", "*", "~~", "`"])(
    "retains two independent %s runs",
    (marker) => {
      const text = `${marker}ABCD${marker}\n\n${marker}EFGH${marker}`;
      const next = shift(selected(text)).state;
      expect(next.doc.toString()).toBe(
        `${marker}AB${marker}\n${marker}GH${marker}`,
      );
      expect(html(next.doc.toString()).replace(/<[^>]*>/gu, "")).toBe("AB\nGH");
    },
  );
  it("retains nested styles and distinct link destinations and titles", () => {
    const text =
      '[**ABCD**](one.md "title")\n\n## selected\n\n[*EFGH*](two.md "other")';
    const next = shift(selected(text)).state;
    expect(next.doc.toString()).toBe(
      '[**AB**](one.md "title")\n[*GH*](two.md "other")',
    );
    expect(html(next.doc.toString())).toBe(
      '<p><a href="one.md" title="title"><strong>AB</strong></a>\n<a href="two.md" title="other"><em>GH</em></a></p>',
    );
    expect(next.selection.main.head).toBe('[**AB**](one.md "title")\n'.length);
  });
  it("materializes a shorthand reference without changing either shared definition", () => {
    const text =
      '[ABCD][]\n\nselected\n\n[EFGH][id]\n\n[ABCD]: one.md "title"\n[id]: two.md';
    const next = shift(selected(text)).state;
    expect(next.doc.toString()).toBe(
      '[AB][ABCD]\n[GH][id]\n\n[ABCD]: one.md "title"\n[id]: two.md',
    );
    expect(html(next.doc.toString())).toContain(
      '<a href="one.md" title="title">AB</a>\n<a href="two.md">GH</a>',
    );
  });
  it.each([
    ["- **ABCD**\n- *EFGH*", "- **AB**\n  *GH*"],
    ["3. **ABCD**\n4. *EFGH*", "3. **AB**\n   *GH*"],
    ["- [x] **ABCD**\n- [ ] *EFGH*", "- [x] **AB**\n  *GH*"],
    ["> **ABCD**\n\n> *EFGH*", "> **AB**\n> *GH*"],
    ["> - **ABCD**\n> - *EFGH*", "> - **AB**\n>   *GH*"],
  ])(
    "continues the same container instead of creating an item: %s",
    (text, expected) => {
      const next = shift(selected(text)).state;
      expect(next.doc.toString()).toBe(expected);
      expect(html(next.doc.toString())).toContain(
        "<strong>AB</strong>\n<em>GH</em>",
      );
      expect((html(next.doc.toString()).match(/<li>/gu) ?? []).length).toBe(
        text.includes("- ") || text.startsWith("3.") ? 1 : 0,
      );
    },
  );
  it.each(["## **ABCD**", "**ABCD**\n---"])(
    "retains the heading metadata on the left: %s",
    (heading) => {
      const next = shift(selected(heading + "\n\n*EFGH*")).state;
      expect(html(next.doc.toString())).toBe(
        "<h2><strong>AB</strong></h2>\n<p><em>GH</em></p>",
      );
    },
  );
  it("keeps Unicode, CRLF and original selection through undo", () => {
    const text = "**甲🙂CD**\r\n\r\n*EFGH乙*";
    const initial = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    });
    let state = initial.update({
      selection: EditorSelection.range(initial.doc.toString().indexOf("GH"), 5),
    }).state;
    const original = state.selection;
    state = shift(state).state;
    expect(state.sliceDoc()).toBe("**甲🙂**\r\n*GH乙*");
    expect(
      undo({
        state,
        dispatch: (transaction) => {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.sliceDoc()).toBe(text);
    expect(state.selection.eq(original)).toBe(true);
  });
  it("handles disjoint replacements and retains the main cursor", () => {
    const text = "**ABCD**\n\n*EFGH*\n\n**IJKL**\n\n*MNOP*";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
          EditorSelection.range(text.indexOf("OP"), text.indexOf("KL")),
        ],
        1,
      ),
    }).state;
    const next = shift(state).state;
    expect(next.doc.toString()).toBe("**AB**\n*GH*\n\n**IJ**\n*OP*");
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.main.head).toBe("**AB**\n*GH*\n\n**IJ**\n".length);
  });
  it("maps a parked prose caret alongside a cross-block replacement", () => {
    const text = "AA\n\n**ABCD**\n\n*EFGH*";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(1),
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const next = shift(state).state;
    expect(next.doc.toString()).toBe("A\nA\n\n**AB**\n*GH*");
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges[0]?.head).toBe(2);
  });
  it("keeps a raw code caret on its existing path while balancing a prose lane", () => {
    const text = "```js\nAB\n```\n\n**ABCD**\n\n*EFGH*";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create([
        EditorSelection.cursor(7),
        EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
      ]),
    }).state;
    const next = shift(state).state;
    expect(next.doc.toString()).toBe("```js\nA\n\tB\n```\n\n**AB**\n*GH*");
  });
  it("maps an ordinary caret in the retained left styled paragraph", () => {
    const text = "**AABBCD**\n\n*EFGH*";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(3),
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const next = shift(state).state;
    expect(next.doc.toString()).toBe("**A\nABB**\n*GH*");
    expect(next.selection.ranges[0]?.head).toBe(4);
    expect(next.selection.mainIndex).toBe(1);
  });
  it("maps an ordinary caret in the retained right styled paragraph", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("GH")),
          EditorSelection.cursor(text.indexOf("H")),
        ],
        1,
      ),
    }).state;
    const next = shift(state).state;
    expect(next.doc.toString()).toBe("**AB**\n*G\nH*");
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.main.head).toBe("**AB**\n*G\n".length);
  });
  it("maps an intraparagraph selection alongside a cross-block replacement", () => {
    const text = "*ABCD*\n\n**ABCD**\n\n*EFGH*";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(2, 4),
          EditorSelection.range(text.lastIndexOf("CD"), text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const next = shift(state).state;
    expect(next.doc.toString()).toBe("*A\nD*\n\n**AB**\n*GH*");
  });
  it("keeps subsequent typing and the line replacement in separate undo events", () => {
    const text = "**ABCD**\n\n*EFGH*";
    let state = selected(text, true);
    const original = state.selection;
    state = shift(state).state;
    const replacement = state.doc.toString();
    state = state.update({
      changes: { from: state.selection.main.head, insert: "X" },
      selection: EditorSelection.cursor(state.selection.main.head + 1),
      userEvent: "input.type",
    }).state;
    expect(state.doc.toString()).toBe("**AB**\nX*GH*");
    expect(
      undo({
        state,
        dispatch: (transaction) => {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(replacement);
    expect(
      undo({
        state,
        dispatch: (transaction) => {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(text);
    expect(state.selection.eq(original)).toBe(true);
  });
  it("does not intercept the existing within-paragraph line break", () => {
    const state = createSourceEditorState({
      text: "**ABCD**",
      mode: "hybrid",
    }).update({ selection: EditorSelection.cursor(4) }).state;
    expect(shift(state).state.doc.toString()).toBe("**AB\nCD**");
  });
  it("leaves source mode on its literal newline path", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const state = createSourceEditorState({ text }).update({
      selection: EditorSelection.range(4, text.indexOf("GH")),
    }).state;
    expect(shift(state).state.doc.toString()).toBe("**AB\nGH*");
  });
  it("leaves read-only content unchanged", () => {
    const state = createSourceEditorState({
      text: "**ABCD**\n\n*EFGH*",
      mode: "hybrid",
      readOnly: true,
    });
    const result = shift(state);
    expect(result.handled).toBe(false);
    expect(result.state).toBe(state);
  });
  it("does not dispatch a command while the view is composing", () => {
    const state = selected("**ABCD**\n\n*EFGH*");
    const result = shift(state, true);
    expect(result.handled).toBe(false);
    expect(result.state).toBe(state);
  });
});
