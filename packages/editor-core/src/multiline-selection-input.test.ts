import { undo } from "@codemirror/commands";
import {
  EditorSelection,
  EditorState,
  Text,
  type Transaction,
} from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { setTypingStyles, typingStyleComposition } from "./typing-style.js";

const html = (source: string) =>
  marked
    .parse(source, { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
const replace = (source: string, value: string, from: number, to: number) => {
  const state = createSourceEditorState({
    text: source,
    mode: "hybrid",
  }).update({
    selection: EditorSelection.range(to, from),
  }).state;
  return state.update({
    ...state.replaceSelection(Text.of(value.split("\n"))),
    userEvent: "input.type",
  }).state;
};

describe("multiline literal selection replacement", () => {
  it("retains both ends and continues the initial style in a new paragraph", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const next = replace(text, "X\nY", text.indexOf("CD"), text.indexOf("GH"));
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX</strong></p>\n<p><strong>Y</strong><em>GH</em></p>",
    );
  });

  it("retains distinct link targets and titles on separate replacement lines", () => {
    const text = '[**ABCD**](one.md "title")\n\n[EFGH](two.md)';
    const next = replace(text, "X\nY", text.indexOf("CD"), text.indexOf("GH"));
    expect(html(next.doc.toString())).toBe(
      '<p><a href="one.md" title="title"><strong>ABX</strong></a></p>\n<p><a href="one.md" title="title"><strong>Y</strong></a><a href="two.md">GH</a></p>',
    );
  });

  it.each(["", "| A |\n| --- |\n| B |", "```js\ncode\n```", "$$\nx+y\n$$"])(
    "replaces selected complete middle blocks with literal lines: %s",
    (middle) => {
      const text = "**ABCD**\n\n" + (middle ? middle + "\n\n" : "") + "*EFGH*";
      const next = replace(
        text,
        "甲*🙂\n[乙]",
        text.indexOf("CD"),
        text.indexOf("GH"),
      );
      expect(html(next.doc.toString())).toBe(
        "<p><strong>AB甲*🙂</strong></p>\n<p><strong>[乙]</strong><em>GH</em></p>",
      );
    },
  );

  it.each(["**", "*", "~~", "`"])(
    "continues each line after replacing all visible %s content",
    (mark) => {
      const text = mark + "ABCD" + mark;
      const next = replace(
        text,
        "X*\nY`",
        mark.length,
        text.length - mark.length,
      );
      const tag = { "**": "strong", "*": "em", "~~": "del", "`": "code" }[mark];
      expect(html(next.doc.toString())).toBe(
        `<p><${tag}>X*</${tag}></p>\n<p><${tag}>Y` + "`" + `</${tag}></p>`,
      );
    },
  );

  it.each([
    '[**ABCD**](one.md "title")',
    '[**ABCD**][ref]\n\n[ref]: one.md "title"',
    "[ABCD][]\n\n[ABCD]: one.md",
    "[ABCD]\n\n[ABCD]: one.md",
  ])("restores whole link labels on each nonempty line: %s", (text) => {
    const next = replace(
      text,
      "X\nY",
      text.indexOf("A"),
      text.indexOf("D") + 1,
    );
    const output = html(next.doc.toString());
    expect(output.match(/href="one.md"/gu)).toHaveLength(2);
    expect(output).toContain(
      text.includes("**") ? "<strong>X</strong>" : ">X</a>",
    );
    expect(output).toContain(
      text.includes("**") ? "<strong>Y</strong>" : ">Y</a>",
    );
    if (text.includes("\n\n"))
      expect(next.doc.toString()).toContain(text.slice(text.indexOf("\n\n")));
  });

  it.each([
    ["- **ABCD**\n- *EFGH*", "- **ABX**\n- **Y**<!---->*GH*"],
    ["7. **ABCD**\n8. *EFGH*", "7. **ABX**\n8. **Y**<!---->*GH*"],
    ["- [x] **ABCD**\n- [ ] *EFGH*", "- [x] **ABX**\n- [ ] **Y**<!---->*GH*"],
    ["> **ABCD**\n> *EFGH*", "> **ABX**\n>\n> **Y**<!---->*GH*"],
    ["> 7. **ABCD**\n> 8. *EFGH*", "> 7. **ABX**\n> 8. **Y**<!---->*GH*"],
  ])("resumes container prefixes in %s", (text, expected) => {
    const next = replace(text, "X\nY", text.indexOf("CD"), text.indexOf("GH"));
    expect(next.doc.toString()).toBe(expected);
    expect(html(next.doc.toString())).toContain(
      "<strong>Y</strong><em>GH</em>",
    );
  });

  it.each(["## **ABCD**\n\n*EFGH*", "**ABCD**\n---\n\n*EFGH*"])(
    "keeps the heading on the first line and continues ordinary prose: %s",
    (text) => {
      const next = replace(
        text,
        "X\nY",
        text.indexOf("CD"),
        text.indexOf("GH"),
      );
      expect(html(next.doc.toString())).toBe(
        "<h2><strong>ABX</strong></h2>\n<p><strong>Y</strong><em>GH</em></p>",
      );
    },
  );

  it.each(["## **ABCD**", "**ABCD**\n---"])(
    "preserves a heading when all its visible styled text is replaced: %s",
    (text) => {
      const next = replace(
        text,
        "X\nY",
        text.indexOf("A"),
        text.indexOf("D") + 1,
      );
      expect(html(next.doc.toString())).toBe(
        "<h2><strong>X</strong></h2>\n<p><strong>Y</strong></p>",
      );
    },
  );

  it.each(["## **ABCD**", "**ABCD**\n---"])(
    "preserves heading metadata for a single replacement line: %s",
    (text) => {
      const next = replace(text, "X", text.indexOf("A"), text.indexOf("D") + 1);
      expect(next.doc.toString()).toBe("## **X**");
    },
  );

  it.each(["## **ABCD**", "**ABCD**\n---"])(
    "keeps an empty heading before a leading replacement newline: %s",
    (text) => {
      const next = replace(
        text,
        "\nY",
        text.indexOf("A"),
        text.indexOf("D") + 1,
      );
      expect(html(next.doc.toString())).toBe(
        "<h2></h2>\n<p><strong>Y</strong></p>",
      );
      expect(next.doc.toString()).not.toMatch(/\*\*\*\*/u);
    },
  );

  it.each(["\nX", "X\n", "X\n\nY", "\n\n"])(
    "handles empty lines without creating empty styles or links: %j",
    (value) => {
      const text = "[**ABCD**](one.md)\n\n[EFGH](two.md)";
      const next = replace(text, value, text.indexOf("CD"), text.indexOf("GH"));
      const output = html(next.doc.toString());
      expect(output).toContain('<a href="one.md"><strong>AB');
      expect(output).toContain('<a href="two.md">GH</a>');
      expect(output).not.toMatch(/<(?:strong|em|a)[^>]*><\/(?:strong|em|a)>/u);
      expect(next.doc.toString()).not.toContain("[](one.md)");
      if (value.endsWith("\n")) {
        const continued = next.update({
          ...next.replaceSelection(Text.of(["Z"])),
          userEvent: "input.type",
        }).state;
        expect(html(continued.doc.toString())).toContain(
          '<p>Z<a href="two.md">GH</a></p>',
        );
      }
    },
  );

  it("preserves parked cursors, different line counts and the main selection", () => {
    const text = "**ABCD**\n\n*EFGH*\n\n尾部";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("GH"), text.indexOf("CD")),
          EditorSelection.cursor(text.length),
        ],
        1,
      ),
    }).state;
    const next = state.update(
      createSelectionInputTransaction(
        state,
        [Text.of(["X", "Y", "Z"]), Text.of(["🙂"])],
        "type",
      )!,
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX</strong></p>\n<p><strong>Y</strong></p>\n<p><strong>Z</strong><em>GH</em></p>\n<p>尾部🙂</p>",
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(2);
    expect(next.selection.main.head).toBe(next.doc.length);
  });

  it("retains a parked cursor's pending style even when its payload is empty", () => {
    const text = "**ABCD**\n\nTail";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [EditorSelection.range(4, 6), EditorSelection.cursor(text.length)],
        1,
      ),
      effects: setTypingStyles.of([
        { at: 6, flags: 1 },
        { at: text.length, flags: 1 },
      ]),
    }).state;
    const replacement = state.update(
      createSelectionInputTransaction(
        state,
        [Text.of(["X", "Y"]), Text.of([""])],
        "type",
      )!,
    ).state;
    const continued = replacement.update({
      ...replacement.replaceSelection(Text.of(["Z"])),
      userEvent: "input.type",
    }).state;
    expect(html(continued.doc.toString())).toBe(
      "<p><strong>ABX</strong></p>\n<p><strong>YZ</strong></p>\n<p>Tail<strong>Z</strong></p>",
    );
  });

  it("builds a replacement without requiring an unrelated optional typing field", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const state = EditorState.create({
      doc: text,
      extensions: [markdown(), EditorState.allowMultipleSelections.of(true)],
      selection: EditorSelection.range(text.indexOf("GH"), 4),
    });
    const next = state.update(
      createSelectionInputTransaction(state, [Text.of(["X", "Y"])], "type")!,
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX</strong></p>\n<p><strong>Y</strong><em>GH</em></p>",
    );
  });

  it("maps inactive carets inside a paragraph rewritten by another break", () => {
    const text = "**ABCD** trailing";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(4, 6),
          EditorSelection.cursor(text.indexOf("ling")),
        ],
        1,
      ),
    }).state;
    const next = state.update(
      createSelectionInputTransaction(
        state,
        [Text.of(["X", "Y"]), Text.of(["Z"])],
        "type",
      )!,
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX</strong></p>\n<p><strong>Y</strong> traiZling</p>",
    );
    expect(
      next.doc.sliceString(
        next.selection.main.head,
        next.selection.main.head + 4,
      ),
    ).toBe("ling");
  });

  it("keeps different line counts for two selected runs", () => {
    const text = "**ABCD**\n\n~~IJKL~~";
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(4, 6),
          EditorSelection.range(text.indexOf("J"), text.indexOf("L")),
        ],
        1,
      ),
    }).state;
    const next = state.update(
      createSelectionInputTransaction(
        state,
        [Text.of(["X", "Y"]), Text.of(["甲", "乙", "丙"])],
        "type",
      )!,
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>ABX</strong></p>\n<p><strong>Y</strong></p>\n<p><del>I甲</del></p>\n<p><del>乙</del></p>\n<p><del>丙</del><del>L</del></p>",
    );
    expect(next.selection.mainIndex).toBe(1);
  });

  it("keeps CRLF and reverses the whole replacement with one undo", () => {
    const text = "**ABCD**\r\n\r\n*EFGH*";
    let state = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    });
    state = state.update({
      selection: EditorSelection.range(state.doc.toString().indexOf("GH"), 4),
    }).state;
    const original = state.selection;
    state = state.update(
      createSelectionInputTransaction(state, [Text.of(["X", "Y"])], "type")!,
    ).state;
    expect(state.sliceDoc()).toBe("**ABX**\r\n\r\n**Y**<!---->*GH*");
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.sliceDoc()).toBe(text);
    expect(state.selection.eq(original)).toBe(true);
  });

  it("continues the final line's style and link, then undoes it separately", () => {
    const text = "[**ABCD**](one.md)\n\n[EFGH](two.md)";
    let state = replace(text, "X\nY", text.indexOf("CD"), text.indexOf("GH"));
    const replacement = state.doc.toString();
    state = state.update({
      ...state.replaceSelection(Text.of(["Z"])),
      userEvent: "input.type",
    }).state;
    expect(html(state.doc.toString())).toContain(
      '<a href="one.md"><strong>YZ</strong></a><a href="two.md">GH</a>',
    );
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(replacement);
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.doc.toString()).toBe(text);
  });

  it("preserves exact source mode input and guarded composition/read-only paths", () => {
    const text = "**ABCD**\n\n*EFGH*";
    const selection = EditorSelection.range(
      text.indexOf("GH"),
      text.indexOf("CD"),
    );
    const source = createSourceEditorState({ text, mode: "source" }).update({
      selection,
    }).state;
    expect(
      source
        .update({
          ...source.replaceSelection(Text.of(["X", "Y"])),
          userEvent: "input.type",
        })
        .state.doc.toString(),
    ).toBe("**ABX\nYGH*");
    const composing = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection,
      effects: typingStyleComposition.of(true),
    }).state;
    expect(
      createSelectionInputTransaction(composing, [Text.of(["X", "Y"])], "type"),
    ).toBeNull();
    const readOnly = createSourceEditorState({
      text,
      mode: "hybrid",
      readOnly: true,
    }).update({ selection }).state;
    expect(
      createSelectionInputTransaction(readOnly, [Text.of(["X", "Y"])], "type"),
    ).toBeNull();
  });
});
