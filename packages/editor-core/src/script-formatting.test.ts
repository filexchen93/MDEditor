import { EditorSelection, type EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { createMarkdownProfile } from "@mdeditor/markdown";
import {
  createMarkdownFormattingTransaction,
  type MarkdownFormatCommand,
} from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { renderSelectionClipboardFragment } from "./selection-clipboard.js";
import { createSourceEditorState } from "./source-editor.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";

function select(text: string, anchor: number, head: number) {
  return createSourceEditorState({ text }).update({
    selection: EditorSelection.single(anchor, head),
  }).state;
}

function format(state: EditorState, command: MarkdownFormatCommand) {
  return state.update(createMarkdownFormattingTransaction(state, command))
    .state;
}

it.each([
  ["superscript", "sup"],
  ["subscript", "sub"],
] as const)(
  "toggles %s and copies a partial Unicode selection",
  (command, tag) => {
    const initial = select("A中文🙂B", 5, 1);
    const applied = format(initial, command);
    expect(applied.doc.toString()).toBe(`A<${tag}>中文🙂</${tag}>B`);
    const range = applied.selection.main;
    expect(range.anchor).toBeGreaterThan(range.head);
    expect(applied.sliceDoc(range.from, range.to)).toBe("中文🙂");
    expect(getMarkdownFormattingContext(applied).active[command]).toBe(true);
    expect(format(applied, command).doc.toString()).toBe("A中文🙂B");

    const partial = applied.update({
      selection: EditorSelection.single(range.from + 2, range.to),
    }).state;
    const render = () => {
      throw new Error("Unexpected whole-source render");
    };
    expect(renderSelectionClipboardFragment(partial, render, "markdown")).toBe(
      `<${tag}>🙂</${tag}>`,
    );
    expect(renderSelectionClipboardFragment(partial, render, "html")).toBe(
      `<p><${tag}>🙂</${tag}></p>`,
    );
  },
);

it("clears nested scripts and emphasis without changing a link destination", () => {
  const text = "A <sup>**[B<sub>2</sub>](docs/ref.md)**</sup> Z";
  const selected = select(text, text.indexOf("<sup>"), text.indexOf(" Z"));
  const cleared = format(selected, "clearStyles");
  expect(cleared.doc.toString()).toBe("A [B2](docs/ref.md) Z");
});

it("applies subscript to part of a table cell while preserving its escaped pipe", () => {
  const text = "| Formula | Name |\n| --- | ---: |\n| H2O \\| CO2 | water |";
  const at = text.indexOf("2");
  const applied = format(select(text, at, at + 1), "subscript");
  expect(applied.doc.toString()).toBe(text.replace("H2O", "H<sub>2</sub>O"));
  expect(format(applied, "subscript").doc.toString()).toBe(text);
});

it("toggles superscript typing without inserting placeholders", () => {
  const type = (state: EditorState, text: string) =>
    state.update({
      ...state.replaceSelection(text),
      userEvent: "input.type",
    }).state;
  const active = format(select("x", 1, 1), "superscript");
  expect(active.doc.toString()).toBe("x");
  expect(getMarkdownFormattingContext(active).active.superscript).toBe(true);
  const typed = type(active, "2");
  expect(typed.doc.toString()).toBe("x<sup>2</sup>");
  expect(type(format(typed, "superscript"), "y").doc.toString()).toBe(
    "x<sup>2</sup>y",
  );
});

it("projects optional script delimiters in the editor and retains escaped text when clearing them", () => {
  const text = "X^2^ H~long\\ text~ $x^2^$ `x^3^`";
  const profile = createMarkdownProfile({ scriptDelimiters: true });
  const initial = createSourceEditorState({ text, markdownProfile: profile });
  const marks = collectProgressiveDecorations(initial, 0, text.length, profile)
    .filter(({ kind }) => kind === "superscript" || kind === "subscript")
    .map(({ from, to }) => initial.sliceDoc(from, to));
  expect(marks).toEqual(["^2^", "~long\\ text~"]);

  const start = text.indexOf("long");
  const state = initial.update({
    selection: EditorSelection.single(start + "long\\ text".length, start),
  }).state;
  expect(getMarkdownFormattingContext(state).active.subscript).toBe(true);
  expect(format(state, "subscript").doc.toString()).toBe(
    "X^2^ Hlong text $x^2^$ `x^3^`",
  );
});
