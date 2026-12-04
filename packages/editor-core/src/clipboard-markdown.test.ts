import { describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { marked } from "marked";
import { createSourceEditorState } from "./source-editor.js";
import { renderSelectionClipboardFragment } from "./selection-clipboard.js";

const render = (source: string) =>
  marked.parse(source, { async: false }).trim();
function copied(text: string, selection: string) {
  const from = text.indexOf(selection);
  expect(from).toBeGreaterThanOrEqual(0);
  const state = createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: EditorSelection.single(from, from + selection.length),
  }).state;
  const result = renderSelectionClipboardFragment(state, render, "markdown");
  expect(state.doc.toString()).toBe(text);
  expect(state.selection.main.from).toBe(from);
  expect(state.selection.main.to).toBe(from + selection.length);
  return result;
}
describe("semantic Markdown copy", () => {
  it.each([
    ["**ABCD**", "**BC**"],
    ["*ABCD*", "*BC*"],
    ["~~ABCD~~", "~~BC~~"],
    ["***ABCD***", "***BC***"],
    ["`ABCD`", "`BC`"],
    ["## ABCD", "## BC"],
    ["ABCD\n----", "## BC"],
    ["> ABCD", "> BC"],
    ["- ABCD\n- keep", "- BC"],
    ["> - [x] **ABCD**\n> - keep", "> - [x] **BC**"],
    ["> 9. ABCD\n> 10. keep", "> 9. BC"],
    [
      '[**ABCD**](https://example.com "中文")',
      '[**BC**](<https://example.com> "中文")',
    ],
    ['[ABCD][ref]\n\n[ref]: one.md "中文"', '[BC](<one.md> "中文")'],
  ])("balances selected BC in %s", (text, expected) => {
    expect(copied(text, "BC")).toBe(expected);
  });
  it("resolves a complete shared image without copying unrelated definitions", () => {
    const image = "![中文][pic]";
    const text = `before ${image} after\n\n[pic]: assets/image.png "标题"\n[secret]: private.md`;
    expect(copied(text, image)).toBe('![中文](<assets/image.png> "标题")');
  });
  it("protects complete inline math from inner Markdown interpretation", () => {
    expect(copied("left $A*B*C$ right", "$A*B*C$")).toBe("$A*B*C$");
  });
  it("projects nested block math once while keeping task and quote context", () => {
    const text = "> - [x] $$\n>   A*B*C\n>   $$\n> - keep";
    const from = text.indexOf("$$"),
      to = text.lastIndexOf("$$") + 2;
    expect(copied(text, text.slice(from, to))).toBe(
      "> - [x] $$\n>   A*B*C\n>   $$",
    );
  });
  it.each([
    ["before\n\n```js\nABCD\n```\n\nafter", "```js\nBC\n```"],
    ["> - ```js\n>   ABCD\n>   ```\n> - keep", "> - ```js\n>   BC\n>   ```"],
    ["> - note\n>\n>       ABCD\n> - keep", "> - ```\n>   BC\n>   ```"],
  ])("keeps literal code through %s", (text, expected) => {
    const result = copied(text, "BC");
    expect(result).toBe(expected);
    expect(render(result!)).toContain("BC");
  });
  it("keeps a longer inline code delimiter around selected backticks", () => {
    expect(copied("before ``a`b`` after", "a`b")).toBe("``a`b``");
  });
  it("renders nested block math from projected content rather than quote/list prefixes", () => {
    const text = "> - $$\n>   A*B*C\n>   $$\n> - keep";
    const from = text.indexOf("$$"),
      to = text.lastIndexOf("$$") + 2;
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.single(from, to),
    }).state;
    const seen: string[] = [];
    expect(
      renderSelectionClipboardFragment(state, (source) => {
        seen.push(source);
        return '<span class="math">formula</span>';
      }),
    ).toContain('<span class="math">formula</span>');
    expect(seen).toEqual(["$$\nA*B*C\n$$"]);
    expect(renderSelectionClipboardFragment(state, render, "markdown")).toBe(
      "> - $$\n>   A*B*C\n>   $$",
    );
  });
  it("projects multiline code for HTML as well as Markdown without copying quote prefixes", () => {
    const text = "> - ```js\n>   AB\n>   CD\n>   ```\n> - keep";
    const selectedText = "B\n>   C";
    const from = text.indexOf(selectedText);
    const state = createSourceEditorState({ text, mode: "hybrid" }).update({
      selection: EditorSelection.single(from, from + selectedText.length),
    }).state;
    const html = renderSelectionClipboardFragment(state, render);
    expect(html).toContain("B\nC");
    expect(html).not.toContain("&gt;");
    expect(renderSelectionClipboardFragment(state, render, "markdown")).toBe(
      "> - ```js\n>   B\n>   C\n>   ```",
    );
  });
  it("preserves the original full-document source including reference definitions", () => {
    const text = "[ref][id]\n\n[id]: file.md\n";
    expect(copied(text, text)).toBe(text);
  });
});
