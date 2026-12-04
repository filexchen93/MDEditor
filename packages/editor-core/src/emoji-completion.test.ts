import { CompletionContext } from "@codemirror/autocomplete";
import { describe, expect, it } from "vitest";
import { emojiCompletion } from "./emoji-completion.js";
import { createSourceEditorState } from "./source-editor.js";
import { findWritingSymbols } from "./writing-symbols.js";

function aliases(
  input: string,
  options: { readOnly?: boolean; emojiSuggestions?: boolean } = {},
) {
  const caret = input.indexOf("¦");
  const base = createSourceEditorState({
    text: input.replace("¦", ""),
    ...options,
  });
  const state = base.update({ selection: { anchor: caret } }).state;
  if (!state.languageDataAt("autocomplete", caret).includes(emojiCompletion))
    return [];
  const context = new CompletionContext(state, caret, false);
  return emojiCompletion(context)?.options.map((option) => option.label) ?? [];
}

describe("writing symbols", () => {
  it("searches Chinese names, English aliases, glyphs and mixed words", () => {
    expect(findWritingSymbols("右箭头").map(({ text }) => text)).toEqual(["→"]);
    expect(findWritingSymbols("  :SMILE:  ").map(({ text }) => text)).toEqual([
      "😄",
    ]);
    expect(findWritingSymbols("👩‍💻 woman").map(({ alias }) => alias)).toEqual([
      "woman_technologist",
    ]);
    expect(findWritingSymbols("zzzzz")).toEqual([]);
  });

  it.each([
    ["正文:smi¦", "smile"],
    ["**:smi¦**", "smile"],
    ["[:smi¦](https://example.test)", "smile"],
    ["> - :tad¦", "tada"],
    [":+1¦", "thumbsup"],
    ["| A | B |\n| --- | --- |\n| x | :smi¦ |", "smile"],
  ])("suggests a matching emoji at %s", (input, alias) => {
    expect(aliases(input)).toContain(alias);
  });

  it.each([
    "\\:smi¦",
    "http://localhost/:smi¦",
    "12:smi¦",
    "正文 :smi¦:",
    "正文 :smi¦le",
    "`:smi¦`",
    "```md\n :smi¦\n```",
    "    :smi¦",
    'title\n\n<span title=":smi¦">x</span>',
    "[link](https://example.test/:smi¦)",
    "$:smi¦$",
    "$$\n :smi¦\n$$",
    "---\ntitle: ':smi¦'\n---",
  ])("preserves literal syntax in %s", (input) => {
    expect(aliases(input)).toEqual([]);
  });

  it("does not suggest in read-only editors or after disabling the preference", () => {
    expect(aliases(":smi¦", { readOnly: true })).toEqual([]);
    expect(aliases(":smi¦", { emojiSuggestions: false })).toEqual([]);
  });
});
