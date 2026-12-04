import { EditorSelection } from "@codemirror/state";
import { marked } from "marked";
import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import { renderSelectionClipboardFragment } from "./selection-clipboard.js";

const render = (source: string) =>
  marked.parse(source, { async: false }).trim();
function fragment(text: string, selected: string, backward = false) {
  const from = text.indexOf(selected);
  const to = from + selected.length;
  expect(from).toBeGreaterThanOrEqual(0);
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.range(
      backward ? to : from,
      backward ? from : to,
    ),
  }).state;
  const result = renderSelectionClipboardFragment(state, render);
  expect(state.doc.toString()).toBe(text);
  expect(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
  ).toBe(selected);
  return result;
}

describe("rich partial clipboard fragments", () => {
  it.each([
    ["**ABCD**", "<strong>BC</strong>"],
    ["*ABCD*", "<em>BC</em>"],
    ["~~ABCD~~", "<del>BC</del>"],
    ["`ABCD`", "<code>BC</code>"],
    ["***ABCD***", "<em><strong>BC</strong></em>"],
  ])("preserves the enclosing style of %s", (text, expected) => {
    expect(fragment(text, "BC")).toBe(`<p>${expected}</p>`);
  });
  it("preserves nested label styles, destination and title", () => {
    expect(fragment('[**ABCD**](one.md "title")', "BC", true)).toBe(
      '<p><a href="one.md" title="title"><strong>BC</strong></a></p>',
    );
  });
  it.each(["[ABCD][shared]", "[ABCD][]", "[ABCD]"])(
    "resolves references outside the selection: %s",
    (link) => {
      const label = link.includes("shared") ? "shared" : "ABCD";
      const text = `${link}\n\n[${label}]: one.md "title"`;
      expect(fragment(text, "BC")).toBe(
        '<p><a href="one.md" title="title">BC</a></p>',
      );
    },
  );
  it("preserves two partial links around a complete table", () => {
    const text =
      "[**ABCD**](one.md)\n\n| A |\n| --- |\n| B |\n\n[*EFGH*](two.md)";
    const selected = text.slice(text.indexOf("CD"), text.indexOf("GH"));
    const value = fragment(text, selected)!;
    expect(value).toContain('<p><a href="one.md"><strong>CD</strong></a></p>');
    expect(value).toContain("<table>");
    expect(value).toContain('<p><a href="two.md"><em>EF</em></a></p>');
    expect(value.replace(/<[^>]*>/gu, "")).toBe(
      "CD" + render("| A |\n| --- |\n| B |").replace(/<[^>]*>/gu, "") + "EF",
    );
  });
  it("retains heading level for partial text", () => {
    expect(fragment("## **ABCD**", "BC")).toBe("<h2><strong>BC</strong></h2>");
  });
  it("retains fenced code language and literal punctuation", () => {
    expect(fragment("```js\nAB<>&CD\n```", "B<>&C")).toBe(
      '<pre><code class="language-js">B&lt;&gt;&amp;C</code></pre>',
    );
  });
  it("retains a partial cell's style and table structure", () => {
    const value = fragment(
      "| A | B |\n| --- | --- |\n| **ABCD** | other |",
      "BC",
    );
    expect(value).toBe(
      "<table><tbody><tr><td><strong>BC</strong></td></tr></tbody></table>",
    );
  });
  it("retains a checked task when copying partial task text", () => {
    expect(fragment("- [x] **ABCD**", "BC")).toBe(
      '<ul><li><input type="checkbox" checked disabled><strong>BC</strong></li></ul>',
    );
  });
  it.each([
    ["> **ABCD**", "<blockquote><p><strong>BC</strong></p></blockquote>"],
    [
      "> - **ABCD**",
      "<blockquote><ul><li><strong>BC</strong></li></ul></blockquote>",
    ],
    [
      "3. other\n3. **ABCD**",
      '<ol start="4"><li><strong>BC</strong></li></ol>',
    ],
    ["**ABCD**\n---", "<h2><strong>BC</strong></h2>"],
    ["**ABCD**\n===", "<h1><strong>BC</strong></h1>"],
    ["    ABCD", "<pre><code>BC</code></pre>"],
    ["$ABCD$", "<p>BC</p>"],
    ["`` ABCD ``", "<p><code>BC</code></p>"],
  ])("preserves semantic context of %s", (text, expected) => {
    expect(fragment(text, "BC")).toBe(expected);
  });
  it("does not lose whitespace at a selected style boundary", () => {
    expect(fragment("**AB CD**", " CD")).toBe("<p><strong> CD</strong></p>");
  });
  it("decodes complete escape/entity atoms without interpreting literal tags", () => {
    const text = "**A\\*&lt;B**";
    expect(fragment(text, "\\*&lt;")).toBe("<p><strong>*&lt;</strong></p>");
  });
  it("keeps an incomplete entity as the selected literal source", () => {
    expect(fragment("**A&amp;B**", "amp")).toBe("<p><strong>amp</strong></p>");
  });
  it("keeps partial URL metadata literal without adding label text", () => {
    expect(fragment("[label](ABCD.md)", "BC")).toBe("<p>BC</p>");
  });
  it("retains an autolink destination while clipping its label", () => {
    expect(fragment("<https://example.com/ABCD>", "BC")).toBe(
      '<p><a href="https://example.com/ABCD">BC</a></p>',
    );
  });
  it("preserves table column alignment and clipped row positions", () => {
    const text = "| Left | Right |\n| :--- | ---: |\n| ABCD | EFGH |";
    const value = fragment(
      text,
      text.slice(text.indexOf("Right"), text.indexOf("CD")),
    );
    expect(value).toBe(
      '<table><thead><tr><th align="left"></th><th align="right">Right</th></tr></thead><tbody><tr><td align="left">AB</td><td align="right"></td></tr></tbody></table>',
    );
  });
  it("copies an escaped pipe in table code as one literal character", () => {
    expect(fragment("| A |\n| --- |\n| `AB\\|CD` |", "B\\|C")).toBe(
      "<table><tbody><tr><td><code>B|C</code></td></tr></tbody></table>",
    );
  });
  it("resolves a fully selected reference image without copying its definition", () => {
    expect(
      fragment('![alt][img]\n\n[img]: pic.png "title"', "![alt][img]"),
    ).toBe('<p><img src="pic.png" alt="alt" title="title"></p>');
  });
  it("retains full middle code and excludes unselected end text", () => {
    const text = "**ABCD**\n\n```js\ncode<>&\n```\n\n*EFGH*";
    expect(
      fragment(text, text.slice(text.indexOf("CD"), text.indexOf("GH"))),
    ).toBe(
      '<p><strong>CD</strong></p><pre><code class="language-js">code&lt;&gt;&amp;\n</code></pre><p><em>EF</em></p>',
    );
  });
  it("copies partial raw HTML as literal text", () => {
    expect(fragment("<div>ABCD</div>", "BC")).toBe("BC");
  });
  it("preserves Unicode text and the original CRLF selection", () => {
    const text = "**甲🙂乙**\r\n\r\n*丁戊*";
    const state = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
      readOnly: true,
    });
    const from = 3,
      to = state.doc.toString().indexOf("戊");
    const selectedState = state.update({
      selection: EditorSelection.range(to, from),
    }).state;
    const before = selectedState.sliceDoc(from, to);
    expect(renderSelectionClipboardFragment(selectedState, render)).toBe(
      "<p><strong>🙂乙</strong></p><p><em>丁</em></p>",
    );
    expect(selectedState.sliceDoc(from, to)).toBe(before);
    expect(before).toContain("\r\n");
  });
  it("keeps the same rich representation in source mode", () => {
    const state = createSourceEditorState({
      text: "**ABCD**",
      mode: "source",
    }).update({ selection: EditorSelection.range(3, 5) }).state;
    expect(renderSelectionClipboardFragment(state, render)).toBe(
      "<p><strong>BC</strong></p>",
    );
  });
  it("defers empty and multiple ranges to the existing clipboard path", () => {
    const state = createSourceEditorState({ text: "ABCD" });
    expect(renderSelectionClipboardFragment(state, render)).toBeNull();
    const selectedState = state.update({
      selection: EditorSelection.create([
        EditorSelection.range(0, 1),
        EditorSelection.range(2, 3),
      ]),
    }).state;
    expect(renderSelectionClipboardFragment(selectedState, render)).toBeNull();
  });
  it("renders complete mathematics once despite inner Markdown nodes", () => {
    const text = "left $A\\*B*C*D$ right";
    const from = text.indexOf("$"),
      to = text.lastIndexOf("$") + 1;
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.range(from, to),
    }).state;
    const seen: string[] = [];
    const result = renderSelectionClipboardFragment(state, (source) => {
      seen.push(source);
      return '<span class="math">formula</span>';
    });
    expect(result).toBe('<p><span class="math">formula</span></p>');
    expect(seen).toEqual(["$A\\*B*C*D$"]);
  });
  it("does not interpret style nodes inside a partial mathematical selection", () => {
    expect(fragment("$A\\*B*C*D$", "B*C*")).toBe("<p>B*C*</p>");
  });
  it.each(["https://example.com/ABCD", "www.example.com/ABCD", "<b>ABCD</b>"])(
    "retains the original renderer's complete paragraph semantics: %s",
    (text) => {
      expect(fragment(text, text)).toBe(render(text));
    },
  );
  it("keeps references when the whole linked paragraph is copied", () => {
    const link = "[**ABCD**][shared]";
    expect(fragment(link + '\n\n[shared]: one.md "title"', link)).toBe(
      '<p><a href="one.md" title="title"><strong>ABCD</strong></a></p>',
    );
  });
  it("keeps the original rendering for a complete document", () => {
    const text =
      '## Title\n\nhttps://example.com\n\n[**ABCD**][shared]\n\n[shared]: one.md "title"';
    expect(fragment(text, text)).toBe(render(text));
  });
  it.each([
    "- https://example.com/ABCD",
    "> www.example.com/ABCD",
    "| A |\n| --- |\n| https://example.com/ABCD |",
  ])(
    "keeps complete block semantics when surrounded by unselected prose: %s",
    (block) => {
      expect(fragment("before\n\n" + block + "\n\nafter", block)).toBe(
        render(block),
      );
    },
  );
});
