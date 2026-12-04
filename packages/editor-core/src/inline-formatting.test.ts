import { EditorSelection } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { marked } from "marked";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { createSourceEditorState } from "./source-editor.js";

function format(
  text: string,
  from: number,
  to: number,
  command: "bold" | "italic" | "strikethrough" = "bold",
) {
  const state = createSourceEditorState({ text }).update({
    selection: EditorSelection.single(from, to),
  }).state;
  return state.update(createMarkdownFormattingTransaction(state, command))
    .state;
}
function html(text: string) {
  return marked
    .parse(text, { async: false, gfm: true })
    .replaceAll(/<!--.*?-->/gu, "")
    .trim();
}

describe("partial and mixed text formatting", () => {
  it.each(["bold", "italic", "strikethrough"] as const)(
    "keeps an emoji as a complete Unicode punctuation boundary for %s",
    (command) => {
      const state = format("A🙂B", 1, 3, command);
      const tag = { bold: "strong", italic: "em", strikethrough: "del" }[
        command
      ];
      expect(html(state.doc.toString())).toBe(`<p>A<${tag}>🙂</${tag}>B</p>`);
      expect(getMarkdownFormattingContext(state).active[command]).toBe(true);
    },
  );
  it("retains horizontal rules when applying a style across surrounding paragraphs", () => {
    const text = "first\n\n---\n\n> ***\n\nlast";
    const state = format(text, 0, text.length);
    expect(state.doc.toString()).toBe("**first**\n\n---\n\n> ***\n\n**last**");
    expect(getMarkdownFormattingContext(state).active.bold).toBe(true);
  });
  it.each(["\n", "\r\n"] as const)(
    "preserves a multiline quote and selection with %j line endings",
    (lineSeparator) => {
      const state = createSourceEditorState({
        text: `> **A${lineSeparator}> B**`,
        lineSeparator,
      }).update({ selection: EditorSelection.single(4, 5) }).state;
      const next = state.update(
        createMarkdownFormattingTransaction(state, "bold"),
      ).state;
      expect(next.sliceDoc()).toBe(`> A${lineSeparator}> **B**`);
      expect(next.doc.toString()).toBe("> A\n> **B**");
      expect(
        next.sliceDoc(next.selection.main.from, next.selection.main.to),
      ).toBe("A");
    },
  );
  it.each(["bold", "italic", "strikethrough"] as const)(
    "applies %s around a code atom inside a word without changing code",
    (command) => {
      const state = format("X`**code**`Y", 5, 9, command);
      const tag = { bold: "strong", italic: "em", strikethrough: "del" }[
        command
      ];
      expect(html(state.doc.toString())).toBe(
        `<p>X<${tag}><code>**code**</code></${tag}>Y</p>`,
      );
      expect(getMarkdownFormattingContext(state).active[command]).toBe(true);
    },
  );
  it.each(["*", "_", "~", "`", "\\", "["])(
    "preserves a literal %j while styling it inside a word",
    (literal) => {
      const state = format(`X${literal}Y`, 1, 2);
      expect(html(state.doc.toString())).toBe(
        `<p>X<strong>${literal}</strong>Y</p>`,
      );
      expect(getMarkdownFormattingContext(state).active.bold).toBe(true);
    },
  );
  it("preserves a literal backslash immediately before a new style", () => {
    const state = format("X\\AB", 2, 3);
    expect(html(state.doc.toString())).toBe("<p>X\\<strong>A</strong>B</p>");
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("A");
  });
  it("uses the completed tree to preserve every code block beyond the initial parse", () => {
    const text = "# **标题**\n\n- 清单\n\n```\n原始代码\n```\n\n".repeat(100);
    const initial = createSourceEditorState({ text }).update({
      selection: EditorSelection.single(0, text.length),
    }).state;
    // This checks completed-tree traversal. Budget expiry is covered below;
    // do not turn machine contention into a requirement to exceed that budget.
    expect(ensureSyntaxTree(initial, initial.doc.length, 1000)).not.toBeNull();
    const state = initial.update(
      createMarkdownFormattingTransaction(initial, "bold"),
    ).state;
    expect(state.doc.toString()).toBe(text.replaceAll("- 清单", "- **清单**"));
  });
  it("never applies a partial or destructive change when a large selection exceeds the parse budget", () => {
    const text = "# **标题**\n\n- 清单\n\n```\n原始代码\n```\n\n".repeat(3000);
    const state = format(text, 0, text.length);
    expect([text, text.replaceAll("- 清单", "- **清单**")]).toContain(
      state.doc.toString(),
    );
  });
  it.each([
    [2, 4, "<p>AB<strong>CD</strong></p>"],
    [3, 5, "<p><strong>A</strong>BC<strong>D</strong></p>"],
    [4, 6, "<p><strong>AB</strong>CD</p>"],
  ])("removes only selected bold text at %i..%i", (from, to, expected) => {
    const state = format("**ABCD**", from, to);
    expect(html(state.doc.toString())).toBe(expected);
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("ABCD".slice(from - 2, to - 2));
    expect(getMarkdownFormattingContext(state).active.bold).toBe(false);
  });
  it("unifies mixed text and removes it on the second command", () => {
    const first = format("**A** B", 0, 7);
    expect(html(first.doc.toString())).toBe("<p><strong>A B</strong></p>");
    expect(getMarkdownFormattingContext(first).active.bold).toBe(true);
    const second = first.update(
      createMarkdownFormattingTransaction(first, "bold"),
    ).state;
    expect(second.doc.toString()).toBe("A B");
  });
  it("preserves italic during partial removal of nested bold", () => {
    const state = format("***ABCD***", 4, 6);
    expect(html(state.doc.toString())).toBe(
      "<p><em><strong>A</strong></em><em>BC</em><em><strong>D</strong></em></p>",
    );
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("BC");
    expect(getMarkdownFormattingContext(state).active).toMatchObject({
      bold: false,
      italic: true,
    });
    expect(
      collectProgressiveDecorations(state).filter(
        (spec) => spec.kind === "style-boundary",
      ),
    ).toHaveLength(2);
  });
  it("preserves strike and italic when adding bold inside a word", () => {
    const text = "X<!---->~~*AB*~~<!---->Y";
    const state = format(text, text.indexOf("A"), text.indexOf("A") + 1);
    expect(html(state.doc.toString())).toBe(
      "<p>X<del><em><strong>A</strong></em></del><del><em>B</em></del>Y</p>",
    );
    expect(getMarkdownFormattingContext(state).active).toMatchObject({
      bold: true,
      italic: true,
      strikethrough: true,
    });
  });
  it("keeps both parsers consistent when adding a nested strike inside a word", () => {
    const state = format("X*AB*Y", 2, 3, "strikethrough");
    expect(html(state.doc.toString())).toBe(
      "<p>X<del><em>A</em></del><em>B</em>Y</p>",
    );
    expect(getMarkdownFormattingContext(state).active).toMatchObject({
      italic: true,
      strikethrough: true,
    });
  });
  it("preserves text and per-character styles for every nested style combination and partial boundary", () => {
    const combinations = [
      "**ABCD**",
      "*ABCD*",
      "~~ABCD~~",
      "***ABCD***",
      "~~**ABCD**~~",
      "~~*ABCD*~~",
      "~~***ABCD***~~",
    ];
    const rendered = (source: string) => {
      const stack: string[] = [];
      const result: { text: string; flags: number }[] = [];
      for (const token of html(source).matchAll(/<[^>]*>|[^<]+/gu)) {
        const value = token[0];
        if (value.startsWith("</")) stack.pop();
        else if (value.startsWith("<")) stack.push(value.slice(1, -1));
        else
          for (const text of value)
            result.push({
              text,
              flags:
                (stack.includes("strong") ? 1 : 0) |
                (stack.includes("em") ? 2 : 0) |
                (stack.includes("del") ? 4 : 0),
            });
      }
      return result;
    };
    for (const text of combinations)
      for (const [command, bit] of [
        ["bold", 1],
        ["italic", 2],
        ["strikethrough", 4],
      ] as const)
        for (const [from, to] of [
          [0, 2],
          [1, 3],
          [2, 4],
          [0, 4],
        ]) {
          const initial = rendered(text);
          const remove = initial
            .slice(from, to)
            .every((character) => character.flags & bit);
          const at = text.indexOf("A");
          const state = format(text, at + from!, at + to!, command);
          const expected = initial.map((character, index) =>
            index >= from! && index < to!
              ? {
                  ...character,
                  flags: remove
                    ? character.flags & ~bit
                    : character.flags | bit,
                }
              : character,
          );
          expect(
            rendered(state.doc.toString()),
            `${text} ${command} ${from}:${to}`,
          ).toEqual(expected);
          const source = state.doc.toString();
          for (const character of expected) {
            const index = source.indexOf(character.text);
            const context = getMarkdownFormattingContext(
              state.update({
                selection: EditorSelection.single(index, index + 1),
              }).state,
            ).active;
            expect(context.bold, source).toBe(Boolean(character.flags & 1));
            expect(context.italic, source).toBe(Boolean(character.flags & 2));
            expect(context.strikethrough, source).toBe(
              Boolean(character.flags & 4),
            );
          }
        }
  });
  it("unifies across headings, lists and table cells while preserving structure and closing heading marks", () => {
    const text =
      "# **A** #\n\n- B\n\n| **C** | D |\n| --- | --- |\n| E | **F** |\n\n```\nG\n```";
    const state = format(text, 0, text.length);
    expect(state.doc.toString()).toBe(
      "# **A** #\n\n- **B**\n\n| **C** | **D** |\n| --- | --- |\n| **E** | **F** |\n\n```\nG\n```",
    );
    expect(html(state.doc.toString())).toContain("<h1");
    expect(html(state.doc.toString())).toContain("<table>");
  });
  it("keeps link addresses and titles unchanged during partial label edits", () => {
    const state = format('**[ABCD](<a b.md> "title")**', 4, 6);
    expect(state.doc.toString()).toBe('[**A**BC**D**](<a b.md> "title")');
    expect(html(state.doc.toString())).toContain(
      '<a href="a%20b.md" title="title"><strong>A</strong>BC<strong>D</strong></a>',
    );
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("BC");
  });
  it("leaves reference definitions and image syntax unchanged", () => {
    const text = '[A][ref] ![photo](photo.png)\n\n[ref]: target.md "title"';
    const state = format(text, 0, text.length);
    expect(state.doc.toString()).toBe(
      '[**A**][ref] ![photo](photo.png)\n\n[ref]: target.md "title"',
    );
  });
  it("treats inline code and escaped characters as intact atoms", () => {
    const code = format("`**literal**`", 3, 6);
    expect(html(code.doc.toString())).toBe(
      "<p><strong><code>**literal**</code></strong></p>",
    );
    const escape = format("a \\* b", 3, 4);
    expect(html(escape.doc.toString())).toBe("<p>a <strong>*</strong> b</p>");
    const literal = createSourceEditorState({ text: "`<!---->`" });
    expect(
      collectProgressiveDecorations(literal).some(
        (spec) => spec.kind === "style-boundary",
      ),
    ).toBe(false);
  });
  it("preserves a backwards Unicode selection and ignores delimiter-only selections", () => {
    const state = format("**中🙂文**", 5, 2);
    expect(html(state.doc.toString())).toBe("<p>中🙂<strong>文</strong></p>");
    expect(state.selection.main.anchor).toBeGreaterThan(
      state.selection.main.head,
    );
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("中🙂");
    expect(format("**ABC**", 0, 2).doc.toString()).toBe("**ABC**");
  });
  it("rewrites a shared styled span once for multiple selections and keeps the main range", () => {
    const state = createSourceEditorState({ text: "**ABCDEF**" }).update({
      selection: EditorSelection.create(
        [EditorSelection.range(2, 3), EditorSelection.range(7, 6)],
        1,
      ),
    }).state;
    const next = state.update(
      createMarkdownFormattingTransaction(state, "bold"),
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p>A<strong>BCD</strong>E<strong>F</strong></p>",
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(
      next.selection.ranges.map((range) => next.sliceDoc(range.from, range.to)),
    ).toEqual(["A", "E"]);
  });
  it("uses one desired style across selections with different initial formatting", () => {
    const state = createSourceEditorState({ text: "**A** B" }).update({
      selection: EditorSelection.create([
        EditorSelection.range(2, 3),
        EditorSelection.range(6, 7),
      ]),
    }).state;
    const next = state.update(
      createMarkdownFormattingTransaction(state, "bold"),
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p><strong>A</strong> <strong>B</strong></p>",
    );
  });
  it("keeps whitespace outside balanced delimiters and retains it in the selection", () => {
    const state = format("a b c", 1, 4);
    expect(html(state.doc.toString())).toBe("<p>a <strong>b</strong> c</p>");
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe(" **b** ");
  });
});
