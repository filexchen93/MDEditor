import {
  EditorSelection,
  type EditorState,
  type Transaction,
} from "@codemirror/state";
import { undo, redo } from "@codemirror/commands";
import { describe, expect, it } from "vitest";
import { marked } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownFormattingTransaction,
  type MarkdownFormatCommand,
} from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import {
  commitTypingComposition,
  typingStyleComposition,
  typingTableInput,
} from "./typing-style.js";
import { createMarkdownProfile } from "@mdeditor/markdown";

function toggle(state: EditorState, command: MarkdownFormatCommand) {
  return state.update(createMarkdownFormattingTransaction(state, command))
    .state;
}
function type(state: EditorState, text: string) {
  const spec = state.changeByRange((range) => ({
    changes: { from: range.from, to: range.to, insert: text },
    range: EditorSelection.cursor(range.from + text.length),
  }));
  return state.update({ ...spec, userEvent: "input.type" }).state;
}
function caret(text = "", at = text.length) {
  return createSourceEditorState({ text }).update({
    selection: EditorSelection.single(at),
  }).state;
}
function html(state: EditorState) {
  return marked
    .parse(state.doc.toString(), { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
}

describe("typing styles at a caret", () => {
  it.each([
    ["bold", "strong"],
    ["italic", "em"],
    ["strikethrough", "del"],
    ["inlineCode", "code"],
  ] as const)(
    "preserves normalized table pipes when typing %s",
    (command, tag) => {
      const text = "| H |\n| --- |\n| AB |";
      const at = text.indexOf("AB") + 2;
      const state = toggle(caret(text, at), command).update({
        changes: { from: at, insert: "\\|" },
        selection: EditorSelection.single(at + 2),
        userEvent: "input.type.table-cell",
        annotations: typingTableInput.of(true),
      }).state;
      expect(html(state)).toContain(`<td>AB<${tag}>|</${tag}></td>`);
      expect(state.selection.main.head).toBe(
        state.doc.toString().lastIndexOf("\\|") + 2,
      );
    },
  );
  it("retains table pipe transport through a composed code-off insertion", () => {
    const text = "| H |\n| --- |\n| `ABCD` |";
    const at = text.indexOf("CD");
    let state = toggle(caret(text, at), "inlineCode");
    state = state.update({ effects: typingStyleComposition.of(true) }).state;
    state = state.update({
      changes: { from: at, insert: "\\|" },
      selection: EditorSelection.single(at + 2),
      userEvent: "input.type.compose",
      annotations: typingTableInput.of(true),
    }).state;
    state = state.update({ effects: typingStyleComposition.of(false) }).state;
    state = state.update(commitTypingComposition(state)!).state;
    expect(html(state)).toContain("<td><code>AB</code>|<code>CD</code></td>");
  });
  it("preserves normalized table line breaks in styled input", () => {
    const text = "| H |\n| --- |\n| AB |";
    const at = text.indexOf("AB") + 2;
    const state = toggle(caret(text, at), "bold").update({
      changes: { from: at, insert: "<br>CD" },
      selection: EditorSelection.single(at + 6),
      userEvent: "input.type.table-cell",
      annotations: typingTableInput.of(true),
    }).state;
    expect(html(state)).toContain("<td>AB<strong><br>CD</strong></td>");
  });
  it("keeps emoji styled when immediately followed by plain word characters", () => {
    let state = type(toggle(caret(), "bold"), "中文🙂");
    state = type(toggle(state, "bold"), "AB");
    expect(html(state)).toBe("<p><strong>中文🙂</strong>AB</p>");
    state = type(toggle(caret("A"), "bold"), "🙂");
    state = type(toggle(state, "bold"), "B");
    expect(html(state)).toBe("<p>A<strong>🙂</strong>B</p>");
  });
  it("preserves a multi-caret composition without formatting intervening text or losing the main range", () => {
    let state = createSourceEditorState({ text: "AB CD" }).update({
      selection: EditorSelection.create(
        [EditorSelection.cursor(1), EditorSelection.cursor(4)],
        1,
      ),
    }).state;
    state = toggle(state, "bold");
    state = state.update({ effects: typingStyleComposition.of(true) }).state;
    state = type(state, "X");
    expect(state.doc.toString()).toBe("AXB CXD");
    state = state.update({ effects: typingStyleComposition.of(false) }).state;
    state = state.update(commitTypingComposition(state)!).state;
    expect(state.doc.toString()).toBe("AXB CXD");
    expect(state.selection.mainIndex).toBe(1);
    expect(state.selection.ranges).toHaveLength(2);
    expect(getMarkdownFormattingContext(state).active.bold).toBe(false);
  });
  it("keeps balanced styles while typing whitespace and literal Markdown punctuation", () => {
    let state = type(toggle(caret(), "bold"), "AB");
    for (const character of [" ", "*", " ", "[", "&", "C"])
      state = type(state, character);
    expect(html(state)).toBe(
      "<p><strong>AB</strong> <strong>*</strong> <strong>[&amp;C</strong></p>",
    );
    expect(state.doc.toString()).not.toContain("x");
    expect(getMarkdownFormattingContext(state).active.bold).toBe(true);
    state = type(toggle(caret(), "inlineCode"), "`");
    state = type(state, " ");
    state = type(state, "*");
    expect(html(state)).toBe("<p><code>` *</code></p>");
  });
  it("changes bold for future typing inside nested code without changing old content", () => {
    let state = toggle(caret("**`ABCD`**", 5), "inlineCode");
    state = toggle(state, "inlineCode");
    state = type(toggle(state, "bold"), "X");
    expect(html(state)).toBe(
      "<p><strong><code>AB</code></strong><code>X</code><strong><code>CD</code></strong></p>",
    );
  });
  it("respects the configured math syntax profile", () => {
    let state = createSourceEditorState({
      text: "$AB$",
      markdownProfile: createMarkdownProfile({
        inlineMath: false,
        blockMath: false,
      }),
    }).update({ selection: EditorSelection.single(2) }).state;
    state = type(toggle(state, "bold"), "X");
    expect(html(state)).toBe("<p>$A<strong>X</strong>B$</p>");
  });
  it("starts and stops future inline-code typing without changing existing code", () => {
    let state = type(toggle(caret(), "inlineCode"), "AB");
    state = type(state, "CD");
    expect(html(state)).toBe("<p><code>ABCD</code></p>");
    state = toggle(state, "inlineCode");
    expect(html(state)).toBe("<p><code>ABCD</code></p>");
    state = type(state, "XY");
    expect(html(state)).toBe("<p><code>ABCD</code>XY</p>");
    state = type(toggle(caret("`ABCD`", 3), "inlineCode"), "X");
    expect(html(state)).toBe("<p><code>AB</code>X<code>CD</code></p>");
  });
  it("combines code and emphasis without losing either typing intent", () => {
    let state = toggle(toggle(caret(), "bold"), "inlineCode");
    state = type(state, "AB");
    expect(html(state)).toBe("<p><strong><code>AB</code></strong></p>");
    state = type(toggle(state, "inlineCode"), "CD");
    expect(html(state)).toBe(
      "<p><strong><code>AB</code></strong><strong>CD</strong></p>",
    );
  });
  it("styles only committed composition text and keeps it as one undo step", () => {
    let state = toggle(caret("**AB**", 2), "bold");
    state = state.update({ effects: typingStyleComposition.of(true) }).state;
    state = state.update({
      changes: { from: 2, insert: "zhong" },
      selection: EditorSelection.single(7),
      userEvent: "input.type.compose.start",
    }).state;
    expect(state.doc.toString()).toBe("**zhongAB**");
    state = state.update({
      changes: { from: 2, to: 7, insert: "中文🙂" },
      selection: EditorSelection.single(6),
      userEvent: "input.type.compose",
    }).state;
    expect(state.doc.toString()).toBe("**中文🙂AB**");
    state = state.update({ effects: typingStyleComposition.of(false) }).state;
    const transaction = commitTypingComposition(state);
    expect(transaction).not.toBeNull();
    state = state.update(transaction!).state;
    expect(html(state)).toBe("<p>中文🙂<strong>AB</strong></p>");
    const target = {
      get state() {
        return state;
      },
      dispatch(transaction: Transaction) {
        state = transaction.state;
      },
    };
    expect(undo(target)).toBe(true);
    expect(state.doc.toString()).toBe("**AB**");
  });
  it("arms and cancels a style without changing text or inserting placeholders", () => {
    let state = caret("start ");
    state = toggle(state, "bold");
    expect(state.doc.toString()).toBe("start ");
    expect(state.selection.main.head).toBe(6);
    expect(getMarkdownFormattingContext(state).active.bold).toBe(true);
    state = toggle(state, "bold");
    expect(getMarkdownFormattingContext(state).active.bold).toBe(false);
    expect(type(state, "中文🙂").doc.toString()).toBe("start 中文🙂");
  });
  it("starts styled Unicode typing and separately switches off subsequent input", () => {
    let state = toggle(caret(), "bold");
    state = type(state, "中");
    state = type(state, "文🙂");
    expect(state.doc.toString()).toBe("**中文🙂**");
    expect(state.selection.main.head).toBe(6);
    state = toggle(state, "bold");
    expect(state.doc.toString()).toBe("**中文🙂**");
    state = type(state, " plain");
    expect(html(state)).toBe("<p><strong>中文🙂</strong> plain</p>");
    expect(getMarkdownFormattingContext(state).active.bold).toBe(false);
  });
  it("changes only future typing in the middle of an existing style", () => {
    let state = toggle(caret("**ABCD**", 4), "bold");
    expect(state.doc.toString()).toBe("**ABCD**");
    state = type(state, "X");
    state = type(state, "Y");
    expect(html(state)).toBe("<p><strong>AB</strong>XY<strong>CD</strong></p>");
    expect(state.selection.main.head).toBe(
      state.doc.toString().indexOf("Y") + 1,
    );
  });
  it("combines requested styles and retains italic when bold is switched off", () => {
    let state = toggle(toggle(caret(), "bold"), "italic");
    state = type(state, "AB");
    expect(html(state)).toBe("<p><em><strong>AB</strong></em></p>");
    state = type(toggle(state, "bold"), "CD");
    expect(html(state)).toBe("<p><em><strong>AB</strong></em><em>CD</em></p>");
    expect(getMarkdownFormattingContext(state).active).toMatchObject({
      bold: false,
      italic: true,
    });
  });
  it("coalesces an adjacent newly styled run without breaking delimiters", () => {
    const state = type(toggle(caret("**AB**"), "bold"), "C");
    expect(html(state)).toBe("<p><strong>ABC</strong></p>");
  });
  it("clears an explicit typing style after pointer or keyboard selection movement", () => {
    let state = toggle(caret("plain", 0), "bold");
    state = state.update({
      selection: EditorSelection.single(3),
      userEvent: "select.pointer",
    }).state;
    expect(getMarkdownFormattingContext(state).active.bold).toBe(false);
    expect(type(state, "X").doc.toString()).toBe("plaXin");
  });
  it("keeps independent caret positions when they share a formatted word", () => {
    let state = createSourceEditorState({ text: "**ABCD**" }).update({
      selection: EditorSelection.create(
        [EditorSelection.cursor(3), EditorSelection.cursor(5)],
        1,
      ),
    }).state;
    state = type(toggle(state, "bold"), "X");
    expect(html(state)).toBe(
      "<p><strong>A</strong>X<strong>BC</strong>X<strong>D</strong></p>",
    );
    expect(state.selection.mainIndex).toBe(1);
    expect(
      state.selection.ranges.map((range) =>
        state.doc.sliceString(range.head - 1, range.head),
      ),
    ).toEqual(["X", "X"]);
  });
  it("formats a text selection while arming its companion caret", () => {
    let state = createSourceEditorState({ text: "AB CD" }).update({
      selection: EditorSelection.create([
        EditorSelection.range(0, 2),
        EditorSelection.cursor(5),
      ]),
    }).state;
    state = toggle(state, "bold");
    expect(html(state)).toBe("<p><strong>AB</strong> CD</p>");
    state = type(state, "X");
    expect(html(state)).toBe("<p><strong>X</strong> CD<strong>X</strong></p>");
    expect(state.selection.ranges).toHaveLength(2);
  });
  it.each([
    "```\nAB\n```",
    "`AB`",
    "$AB$",
    "$$\nAB\n$$",
    "[x](AB)",
    "![AB](image.png)",
  ])("preserves literal typing in protected syntax %j", (text) => {
    const at = text.indexOf("B");
    const state = type(toggle(caret(text, at), "bold"), "X");
    expect(state.doc.toString()).toBe(text.slice(0, at) + "X" + text.slice(at));
  });
  it("keeps a protected companion caret while styling ordinary text", () => {
    let state = createSourceEditorState({ text: "AB `CD`" }).update({
      selection: EditorSelection.create([
        EditorSelection.cursor(1),
        EditorSelection.cursor(5),
      ]),
    }).state;
    state = type(toggle(state, "bold"), "X");
    expect(html(state)).toBe("<p>A<strong>X</strong>B <code>CXD</code></p>");
    expect(state.selection.ranges).toHaveLength(2);
  });
  it("does not apply pending styles to pasted Markdown or a structural newline", () => {
    const state = toggle(caret(), "bold");
    const paste = state.update({
      changes: { from: 0, insert: "# heading" },
      selection: EditorSelection.single(9),
      userEvent: "input.paste",
    }).state;
    expect(paste.doc.toString()).toBe("# heading");
    expect(getMarkdownFormattingContext(paste).active.bold).toBe(false);
    const line = type(state, "\n");
    expect(type(line, "text").doc.toString()).toBe("\ntext");
  });
  it("undoes and redoes styled typing without a separate formatting edit", () => {
    let state = type(toggle(caret(), "bold"), "中文");
    const target = {
      get state() {
        return state;
      },
      dispatch(transaction: Transaction) {
        state = transaction.state;
      },
    };
    expect(undo(target)).toBe(true);
    expect(state.doc.toString()).toBe("");
    expect(redo(target)).toBe(true);
    expect(state.doc.toString()).toBe("**中文**");
  });
});
