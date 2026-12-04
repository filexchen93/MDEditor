import { EditorSelection } from "@codemirror/state";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { createMarkdownFormattingTransaction } from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";

function format(
  text: string,
  from: number,
  to: number,
  command: "inlineCode" | "bold" = "inlineCode",
) {
  const state = createSourceEditorState({ text }).update({
    selection: EditorSelection.single(from, to),
  }).state;
  return state.update(createMarkdownFormattingTransaction(state, command))
    .state;
}
const html = (source: string) =>
  marked
    .parse(source, { async: false })
    .replaceAll(/<!---->/gu, "")
    .trim();
describe("partial inline-code formatting", () => {
  it.each(["AB\\|CD", "AB&#124;CD"])(
    "retains table columns when adding code to %s",
    (cell) => {
      const source = `| H | Other |\n| --- | --- |\n| ${cell} | kept |`;
      const from = source.indexOf(cell);
      const state = format(source, from, from + cell.length);
      expect(html(state.doc.toString())).toContain(
        "<td><code>AB|CD</code></td>\n<td>kept</td>",
      );
      expect(
        state.sliceDoc(state.selection.main.from, state.selection.main.to),
      ).toBe("AB\\|CD");
    },
  );
  it("retains table pipe transport when removing an entire code span", () => {
    const source = "| H | Other |\n| --- | --- |\n| `AB\\|CD` | kept |";
    const from = source.indexOf("`AB");
    const state = format(source, from, from + "`AB\\|CD`".length);
    expect(html(state.doc.toString())).toContain(
      "<td>AB|CD</td>\n<td>kept</td>",
    );
    expect(state.doc.toString()).toContain("| AB\\|CD | kept |");
  });
  it.each([0, 1])(
    "treats the table pipe escape as one atom at selection offset %s",
    (offset) => {
      const source = "| H |\n| --- |\n| `AB\\|CD` |";
      const from = source.indexOf("\\|") + offset;
      const state = format(source, from + 1, from);
      expect(html(state.doc.toString())).toContain(
        "<td><code>AB</code>|<code>CD</code></td>",
      );
      expect(
        state.sliceDoc(state.selection.main.from, state.selection.main.to),
      ).toBe("\\|");
      expect(state.selection.main.anchor).toBeGreaterThan(
        state.selection.main.head,
      );
      const replaced = state.update({
        changes: {
          from: state.selection.main.from,
          to: state.selection.main.to,
          insert: "X",
        },
      }).state;
      expect(html(replaced.doc.toString())).toContain(
        "<td><code>AB</code>X<code>CD</code></td>",
      );
    },
  );
  it("keeps literal HTML inside table code literal after removing code", () => {
    const cell = "`AB<br>CD`";
    const source = `| H |\n| --- |\n| ${cell} |`;
    const from = source.indexOf(cell);
    expect(
      html(format(source, from, from + cell.length).doc.toString()),
    ).toContain("<td>AB&lt;br&gt;CD</td>");
  });
  it("preserves every other nested style during all partial code toggles", () => {
    for (const mark of ["", "*", "**", "***", "~~", "~~*", "~~**", "~~***"]) {
      const close = mark.startsWith("~~") ? mark.slice(2) + "~~" : mark;
      for (const [from, to] of [
        [0, 2],
        [1, 3],
        [2, 4],
        [0, 4],
      ]) {
        const source = `${mark}\`ABCD\`${close}`;
        const state = format(
          source,
          mark.length + 1 + from!,
          mark.length + 1 + to!,
        );
        const result = html(state.doc.toString());
        for (const letter of "ABCD") {
          const parts = result.split(letter);
          const before = parts[0]!;
          const open = (tag: string) =>
            before.split(`<${tag}>`).length > before.split(`</${tag}>`).length;
          const index = "ABCD".indexOf(letter);
          expect(open("code"), result).toBe(index < from! || index >= to!);
          expect(open("strong"), result).toBe(mark.includes("**"));
          expect(open("em"), result).toBe(
            mark.replace("~~", "").length % 2 === 1,
          );
          expect(open("del"), result).toBe(mark.startsWith("~~"));
        }
      }
    }
  });
  it.each([
    [0, 2],
    [1, 3],
    [2, 4],
  ])("removes only the selected code content %s:%s", (from, to) => {
    const state = format("`ABCD`", from + 1, to + 1);
    expect(html(state.doc.toString())).toBe(
      `<p>${from ? `<code>${"ABCD".slice(0, from)}</code>` : ""}${"ABCD".slice(from, to)}${to < 4 ? `<code>${"ABCD".slice(to)}</code>` : ""}</p>`,
    );
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("ABCD".slice(from, to));
    expect(getMarkdownFormattingContext(state).active.inlineCode).toBe(false);
  });
  it("unifies mixed plain and code text without duplicating delimiters", () => {
    const state = format("`AB` CD", 0, 7);
    expect(html(state.doc.toString())).toBe("<p><code>AB CD</code></p>");
    expect(getMarkdownFormattingContext(state).active.inlineCode).toBe(true);
  });
  it("retains surrounding bold while removing code from its middle", () => {
    const state = format("**`ABCD`**", 4, 6);
    expect(html(state.doc.toString())).toBe(
      "<p><strong><code>A</code></strong><strong>BC</strong><strong><code>D</code></strong></p>",
    );
    expect(getMarkdownFormattingContext(state).active).toMatchObject({
      bold: true,
      inlineCode: false,
    });
  });
  it.each(["**x**", "<b>", "&amp;", "$x$", "[x](y)"])(
    "preserves literal code content when removing code: %s",
    (text) => {
      const state = format(`\`${text}\``, 0, text.length + 2);
      const expected = text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      expect(html(state.doc.toString())).toBe(`<p>${expected}</p>`);
    },
  );
  it("decodes visible escapes and entities before adding code", () => {
    const source = "\\* &amp; &#x1f642;";
    const state = format(source, 0, source.length);
    expect(html(state.doc.toString())).toBe("<p><code>* &amp; 🙂</code></p>");
  });
  it("retains both visible padding spaces and literal backticks", () => {
    const state = format("z  A`B  x", 1, 8);
    expect(html(state.doc.toString())).toBe("<p>z<code>  A`B  </code>x</p>");
    const next = state.update(
      createMarkdownFormattingTransaction(state, "inlineCode"),
    ).state;
    expect(html(next.doc.toString())).toBe("<p>z  A`B  x</p>");
  });
  it("preserves reverse selections and separate ranges within one code span", () => {
    const state = createSourceEditorState({ text: "`ABCDEF`" }).update({
      selection: EditorSelection.create(
        [EditorSelection.range(2, 1), EditorSelection.range(5, 6)],
        1,
      ),
    }).state;
    const next = state.update(
      createMarkdownFormattingTransaction(state, "inlineCode"),
    ).state;
    expect(html(next.doc.toString())).toBe(
      "<p>A<code>BCD</code>E<code>F</code></p>",
    );
    expect(next.selection.mainIndex).toBe(1);
    expect(
      next.selection.ranges.map((range) => next.sliceDoc(range.from, range.to)),
    ).toEqual(["A", "E"]);
    expect(next.selection.ranges[0]!.anchor).toBeGreaterThan(
      next.selection.ranges[0]!.head,
    );
  });
  it("keeps math unchanged during whole-block text formatting and excludes it from feedback", () => {
    const source =
      "# **AB** $x*y$\n\n$$\nx**y\n$$\n\n| **CD** | $z$ |\n| --- | --- |";
    const next = format(source, 0, source.length, "bold");
    expect(next.doc.toString()).toBe(
      "# AB $x*y$\n\n$$\nx**y\n$$\n\n| CD | $z$ |\n| --- | --- |",
    );
    expect(getMarkdownFormattingContext(next).active.bold).toBe(false);
    const text = "AB $x$ CD";
    const code = format(text, 0, text.length);
    expect(code.doc.toString()).toBe("`AB `$x$` CD`");
  });
});
