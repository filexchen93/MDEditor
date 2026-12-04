import { undo } from "@codemirror/commands";
import { EditorSelection, Text, type EditorState } from "@codemirror/state";
import { marked, type Token, type Tokens } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createSelectionInputTransaction } from "./selection-input.js";
import { typingStyleComposition } from "./typing-style.js";

const label = '[**ABCD**](one.md "first")';
const value = "```js\nconst z = 1;\n```";
const html = (text: string) =>
  marked.parse(text, { async: false }).replaceAll("<!---->", "").trim();
function codePaths(tokens: Token[], path: string[] = []): string[][] {
  return tokens.flatMap((token) => {
    if (token.type === "code") return [path];
    if (token.type === "list")
      return (token as Tokens.List).items.flatMap((item) =>
        codePaths(item.tokens, [...path, "list", "item"]),
      );
    if (token.type === "blockquote")
      return codePaths((token as Tokens.Blockquote).tokens, [...path, "quote"]);
    return [];
  });
}
function selected(text: string, from: number, to = from, reverse = false) {
  return createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(reverse ? to : from, reverse ? from : to),
  }).state;
}
function paste(initial: EditorState, values = [value]) {
  const spec = createSelectionInputTransaction(
    initial,
    values.map((text) => Text.of(text.split("\n"))),
    "paste",
  );
  expect(spec).not.toBeNull();
  return initial.update(spec!).state;
}
function undoOnce(state: EditorState) {
  expect(
    undo({
      state,
      dispatch(transaction) {
        state = transaction.state;
      },
    }),
  ).toBe(true);
  return state;
}

const containers = [
  ["- ", "  ", ["list", "item"]],
  ["> ", "> ", ["quote"]],
  ["> > ", "> > ", ["quote", "quote"]],
  ["- > ", "  > ", ["list", "item", "quote"]],
  ["> 3. ", ">    ", ["quote", "list", "item"]],
  ["- - ", "    ", ["list", "item", "list", "item"]],
  ["> - [x] ", ">   ", ["quote", "list", "item"]],
] as const;
describe("Markdown block paste in prose containers", () => {
  for (const [prefix, continuation, path] of containers)
    for (const range of [false, true])
      it(`${prefix} ${range ? "selection" : "caret"} retains the code and both link halves`, () => {
        const text = prefix + label + "\n\nEnd";
        const initial = selected(
          text,
          text.indexOf("CD"),
          text.indexOf("CD") + (range ? 1 : 0),
          range,
        );
        const right = range ? "D" : "CD";
        const expected = `${prefix}[**AB**](one.md "first")\n${continuation.trimEnd()}\n${continuation}\`\`\`js\n${continuation}const z = 1;\n${continuation}\`\`\`\n${continuation.trimEnd()}\n${continuation}[**${right}**](one.md "first")\n\nEnd`;
        let next = paste(initial);
        expect(next.doc.toString()).toBe(expected);
        expect(codePaths(marked.lexer(expected))).toEqual([[...path]]);
        const output = html(next.doc.toString());
        expect(output).toContain(
          '<a href="one.md" title="first"><strong>AB</strong></a>',
        );
        expect(output).toContain(
          `<a href="one.md" title="first"><strong>${right}</strong></a>`,
        );
        expect(output).toContain(
          '<pre><code class="language-js">const z = 1;\n</code></pre>',
        );
        expect(next.doc.sliceString(next.selection.main.head)).toBe(
          `[**${right}**](one.md "first")\n\nEnd`,
        );
        next = next.update({
          changes: { from: next.selection.main.head, insert: "Q" },
          selection: { anchor: next.selection.main.head + 1 },
          userEvent: "input.type",
        }).state;
        expect(next.doc.toString()).toBe(
          expected.replace(`[**${right}**]`, `Q[**${right}**]`),
        );
        next = undoOnce(next);
        expect(next.doc.toString()).toBe(expected);
        next = undoOnce(next);
        expect(next.doc.toString()).toBe(text);
        expect(next.selection.eq(initial.selection)).toBe(true);
      });

  it.each(["# ", "", "- [x] "])(
    "balances a caret block paste in plain prose, heading and task: %s",
    (prefix) => {
      const text = prefix + label;
      const initial = selected(text, text.indexOf("CD"));
      const next = paste(initial);
      const continuation = prefix.startsWith("-") ? "  " : "";
      const tail = prefix === "# " ? "# " : continuation;
      const expected = `${prefix}[**AB**](one.md "first")\n\n${continuation}\`\`\`js\n${continuation}const z = 1;\n${continuation}\`\`\`\n\n${tail}[**CD**](one.md "first")`;
      expect(next.doc.toString()).toBe(expected);
      expect(
        html(expected).match(/<a href="one.md" title="first">/gu),
      ).toHaveLength(2);
      expect(undoOnce(next).selection.eq(initial.selection)).toBe(true);
    },
  );
  it.each([
    "| C |\n| --- |\n| D |",
    "> pasted\n>\n> nested",
    "- A\n- B",
    "## pasted",
    "first\n\nsecond",
  ])(
    "retains independent pasted block semantics in a quote-in-list: %s",
    (block) => {
      const text = "- > " + label;
      const next = paste(selected(text, text.indexOf("CD")), [block]);
      const output = html(next.doc.toString());
      expect(output).toContain(html(block));
      expect(next.doc.toString()).toContain("\n  >\n  > [**CD**]");
      expect(output.match(/href="one.md"/gu)).toHaveLength(2);
    },
  );
  it("preserves distinct ordered right items and their existing numbers", () => {
    const text =
      '> 9. [**ABCD**](one.md "first")\n> 10. [*EFGH*](two.md "second")\n> 11. keep';
    const initial = selected(
      text,
      text.indexOf("CD"),
      text.indexOf("GH"),
      true,
    );
    const next = paste(initial);
    expect(next.doc.toString()).toBe(
      '> 9. [**AB**](one.md "first")\n>\n>    ```js\n>    const z = 1;\n>    ```\n>\n> 10. [*GH*](two.md "second")\n> 11. keep',
    );
    expect(codePaths(marked.lexer(next.doc.toString()))).toEqual([
      ["quote", "list", "item"],
    ]);
    expect(html(next.doc.toString()).match(/<li>/gu)).toHaveLength(3);
    expect(undoOnce(next).selection.eq(initial.selection)).toBe(true);
  });
  it("keeps an empty container marker without inserting a duplicate empty block", () => {
    const text = "- > ";
    const initial = selected(text, text.length);
    const next = paste(initial);
    expect(next.doc.toString()).toBe(
      "- > ```js\n  > const z = 1;\n  > ```\n  >\n  > ",
    );
    expect(codePaths(marked.lexer(next.doc.toString()))).toEqual([
      ["list", "item", "quote"],
    ]);
    expect(next.selection.main.head).toBe(next.doc.length);
    expect(undoOnce(next).doc.toString()).toBe(text);
  });
  it("guards read-only, composition and partial link metadata", () => {
    const text = "- > " + label;
    const initial = selected(text, text.indexOf("CD"));
    const composing = initial.update({
      effects: typingStyleComposition.of(true),
    }).state;
    const readOnly = createSourceEditorState({
      text,
      mode: "hybrid",
      readOnly: true,
    });
    for (const state of [
      composing,
      readOnly,
      selected(text, text.indexOf("one.md") + 2),
    ])
      expect(
        createSelectionInputTransaction(
          state,
          [Text.of(value.split("\n"))],
          "paste",
        ),
      ).toBeNull();
  });

  it("preserves two independent blocks, mixed caret/range lanes and main range", () => {
    const text =
      '- > [**ABCD**](one.md "first")\n\n> 3. [*EFGH*](two.md "second")\n\nEnd';
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD") + 1, text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const next = paste(initial, [value, "| C |\n| --- |\n| D |"]);
    expect(next.doc.toString()).toBe(
      '- > [**AB**](one.md "first")\n  >\n  > ```js\n  > const z = 1;\n  > ```\n  >\n  > [**D**](one.md "first")\n\n> 3. [*EF*](two.md "second")\n>\n>    | C |\n>    | --- |\n>    | D |\n>\n>    [*GH*](two.md "second")\n\nEnd',
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(2);
    expect(codePaths(marked.lexer(next.doc.toString()))).toEqual([
      ["list", "item", "quote"],
    ]);
    expect(html(next.doc.toString())).toContain("<table>");
    expect(undoOnce(next).selection.eq(initial.selection)).toBe(true);
  });
  it("balances two carets within the same styled link around two independent blocks", () => {
    const text = '- > [**ABCDEFGH**](one.md "first")';
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(text.indexOf("CD")),
          EditorSelection.cursor(text.indexOf("GH")),
        ],
        1,
      ),
    }).state;
    const next = paste(initial, ["## one", "## two"]);
    expect(next.doc.toString()).toBe(
      '- > [**AB**](one.md "first")\n  >\n  > ## one\n  >\n  > [**CDEF**](one.md "first")\n  >\n  > ## two\n  >\n  > [**GH**](one.md "first")',
    );
    expect(html(next.doc.toString()).match(/href="one.md"/gu)).toHaveLength(3);
    expect(next.selection.ranges).toHaveLength(2);
    expect(undoOnce(next).selection.eq(initial.selection)).toBe(true);
  });
  it("retains CRLF serialization and a trailing pasted newline", () => {
    const text = "> > " + label + "\r\n\r\nEnd";
    const initial = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    }).update({
      selection: { anchor: text.indexOf("CD") },
    }).state;
    const next = paste(initial, ["first\n\nsecond\n"]);
    expect(next.sliceDoc()).not.toMatch(/(?<!\r)\n/u);
    expect(next.doc.toString()).toBe(
      '> > [**AB**](one.md "first")\n> >\n> > first\n> >\n> > second\n> >\n> >\n> > [**CD**](one.md "first")\n\nEnd',
    );
    expect(html(next.doc.toString()).match(/<blockquote>/gu)).toHaveLength(2);
    expect(undoOnce(next).sliceDoc()).toBe(text);
  });
  it.each(["", "> ", "- > "])(
    "preserves both retained Setext heading roles: %s",
    (prefix) => {
      const continuation = prefix === "- > " ? "  > " : prefix;
      const text = prefix + label + "\n" + continuation + "---";
      const next = paste(selected(text, text.indexOf("CD")));
      expect(codePaths(marked.lexer(next.doc.toString()))).toEqual([
        prefix === "- > " ? ["list", "item", "quote"] : prefix ? ["quote"] : [],
      ]);
      const output = html(next.doc.toString());
      expect(output).toContain(
        '<h2><a href="one.md" title="first"><strong>AB</strong></a></h2>',
      );
      expect(output).toContain(
        '<h2><a href="one.md" title="first"><strong>CD</strong></a></h2>',
      );
    },
  );
  it.each(["> ## ", "- ## "])(
    "retains heading roles inside the original container: %s",
    (prefix) => {
      const text = prefix + label;
      const next = paste(selected(text, text.indexOf("CD")));
      const output = html(next.doc.toString());
      expect(output.match(/<h2>/gu)).toHaveLength(2);
      expect(codePaths(marked.lexer(next.doc.toString()))).toEqual([
        prefix.startsWith("-") ? ["list", "item"] : ["quote"],
      ]);
      if (prefix.startsWith("-"))
        expect(output.match(/<li>/gu)).toHaveLength(1);
    },
  );
  it("preserves the shared reference identity and original definition", () => {
    const text =
      '- > [**ABCD**][shared]\n\n[shared]: https://example.test "title"\n';
    const next = paste(selected(text, text.indexOf("CD")));
    expect(next.doc.toString()).toBe(
      '- > [**AB**][shared]\n  >\n  > ```js\n  > const z = 1;\n  > ```\n  >\n  > [**CD**][shared]\n\n[shared]: https://example.test "title"\n',
    );
    expect(
      html(next.doc.toString()).match(
        /href="https:\/\/example.test" title="title"/gu,
      ),
    ).toHaveLength(2);
  });
  it("retains both checked items when the right endpoint belongs to another task", () => {
    const text =
      '- [x] [**ABCD**](one.md "first")\n- [x] [*EFGH*](two.md "second")\n- [ ] keep';
    const next = paste(selected(text, text.indexOf("CD"), text.indexOf("GH")));
    expect(next.doc.toString()).toBe(
      '- [x] [**AB**](one.md "first")\n\n  ```js\n  const z = 1;\n  ```\n\n- [x] [*GH*](two.md "second")\n- [ ] keep',
    );
    expect(html(next.doc.toString()).match(/checked=""/gu)).toHaveLength(2);
  });
  it("combines literal code, a nested caret and a table range without losing their positions", () => {
    const text =
      '```txt\nABCD\n```\n\n- > [**EFGH**](one.md "first")\n\n| A |\n| --- |\n| IJKL |';
    const initial = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(text.indexOf("CD"), text.indexOf("CD") + 2),
          EditorSelection.cursor(text.indexOf("GH")),
          EditorSelection.range(text.indexOf("KL"), text.indexOf("KL") + 2),
        ],
        1,
      ),
    }).state;
    const next = paste(initial, ["\n```\nZ", value, "[K](k.md)"]);
    expect(next.doc.toString()).toBe(
      '````txt\nAB\n```\nZ\n````\n\n- > [**EF**](one.md "first")\n  >\n  > ```js\n  > const z = 1;\n  > ```\n  >\n  > [**GH**](one.md "first")\n\n| A |\n| --- |\n| IJ<!---->[K](k.md) |',
    );
    expect(codePaths(marked.lexer(next.doc.toString()))).toEqual([
      [],
      ["list", "item", "quote"],
    ]);
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(3);
    expect(
      next.doc.sliceString(
        next.selection.ranges[0]!.head - 1,
        next.selection.ranges[0]!.head,
      ),
    ).toBe("Z");
    expect(undoOnce(next).selection.eq(initial.selection)).toBe(true);
  });
});
