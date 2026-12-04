import { describe, expect, it, vi } from "vitest";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import {
  createSourceEditorState,
  createEditorPreferencesExtension,
  getTableCellTarget,
} from "./source-editor.js";

const prefixes = ["", "> ", "- ", "> - ", "- > ", "> 3. ", "- - ", "  "];
const continuation = (prefix: string) =>
  prefix.replace(/(?:[-+*]|\d+[.)]) /gu, (mark) => " ".repeat(mark.length));
function document(prefix: string, count: number) {
  const next = continuation(prefix);
  return (
    "Before\n\n" +
    prefix +
    "| header-one | header-two |\n" +
    next +
    "| --- | --- |\n" +
    Array.from(
      { length: count },
      (_, index) => `${next}| left-${index} | right-${index} |`,
    ).join("\n") +
    "\n\nAfter"
  );
}
function parsed(text: string, separator: "\n" | "\r\n" = "\n") {
  const state = createSourceEditorState({
    text: text.replaceAll("\n", separator),
    lineSeparator: separator,
  });
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  return state.update({}).state;
}

describe("table navigation reads only the needed rows", () => {
  for (const prefix of prefixes) {
    it(`keeps same-row work bounded in ${JSON.stringify(prefix)}`, () => {
      for (const count of [100, 1000]) {
        const text = document(prefix, count),
          state = parsed(text);
        const index = Math.floor(count / 2),
          left = text.indexOf(`left-${index} `),
          right = text.indexOf(`right-${index} `),
          line = state.doc.lineAt(left);
        for (const direction of [-1, 1] as const) {
          const lineAt = vi.spyOn(state.doc, "lineAt"),
            lineByNumber = vi.spyOn(state.doc, "line"),
            slice = vi.spyOn(state.doc, "sliceString"),
            iterate = vi.spyOn(syntaxTree(state), "iterate");
          try {
            expect(
              getTableCellTarget(
                state,
                (direction === 1 ? left : right) + 1,
                direction,
              ),
            ).toEqual({ anchor: direction === 1 ? right : left });
            expect(
              lineAt.mock.calls.length + lineByNumber.mock.calls.length,
            ).toBeLessThanOrEqual(4);
            for (const [position] of lineAt.mock.calls) {
              expect(position).toBeGreaterThanOrEqual(line.from);
              expect(position).toBeLessThanOrEqual(line.to);
            }
            expect(lineByNumber).not.toHaveBeenCalled();
            for (const [from, to] of slice.mock.calls) {
              expect(from).toBeGreaterThanOrEqual(line.from);
              expect(to).toBeLessThanOrEqual(line.to);
            }
            expect(iterate.mock.calls.length).toBeLessThanOrEqual(2);
            for (const [range] of iterate.mock.calls) {
              expect(range.from).toBe(line.from);
              expect(range.to).toBe(line.to);
            }
          } finally {
            vi.restoreAllMocks();
          }
        }
        expect(state.doc.toString()).toBe(text);
      }
    });

    it(`crosses the header separator without reading distant rows in ${JSON.stringify(prefix)}`, () => {
      for (const count of [100, 1000]) {
        const text = document(prefix, count),
          state = parsed(text);
        const header = text.indexOf("header-two"),
          body = text.indexOf("left-0");
        for (const direction of [-1, 1] as const) {
          const lines = vi.spyOn(state.doc, "line"),
            iterate = vi.spyOn(syntaxTree(state), "iterate");
          try {
            expect(
              getTableCellTarget(
                state,
                (direction === 1 ? header : body) + 1,
                direction,
              ),
            ).toEqual({ anchor: direction === 1 ? body : header });
            expect(lines.mock.calls.length).toBeLessThanOrEqual(2);
            expect(iterate.mock.calls.length).toBeLessThanOrEqual(3);
            for (const [number] of lines.mock.calls)
              expect(number).toBeLessThanOrEqual(5);
          } finally {
            vi.restoreAllMocks();
          }
        }
        expect(state.doc.toString()).toBe(text);
      }
    });
  }
});

describe("cursor scroll context", () => {
  for (const fontSize of [12, 16, 24])
    it(`keeps a line of vertical context at font size ${fontSize}`, () => {
      const state = createSourceEditorState({
        text: "Before 中文🙂",
        fontSize,
      });
      expect(state.facet(EditorView.cursorScrollMargin)).toEqual({
        x: 5,
        y: fontSize * 2,
      });
    });
  it("retains the five-pixel minimum for a small client-provided font", () => {
    const state = createSourceEditorState({ text: "Before", fontSize: 1 });
    expect(state.facet(EditorView.cursorScrollMargin)).toEqual({ x: 5, y: 5 });
  });
  it("updates context with font preferences without changing text or selection", () => {
    const preferences = new Compartment();
    const state = EditorState.create({
      doc: "Keep 中文🙂",
      selection: { anchor: 2 },
      extensions: [
        preferences.of(
          createEditorPreferencesExtension({
            fontSize: 12,
            lineWrapping: true,
          }),
        ),
      ],
    });
    const transaction = state.update({
      effects: preferences.reconfigure(
        createEditorPreferencesExtension({ fontSize: 24, lineWrapping: true }),
      ),
    });
    expect(transaction.state.facet(EditorView.cursorScrollMargin)).toEqual({
      x: 5,
      y: 48,
    });
    expect(transaction.docChanged).toBe(false);
    expect(transaction.selection).toBeUndefined();
    expect(transaction.state.doc.toString()).toBe(state.doc.toString());
    expect(transaction.state.selection.eq(state.selection)).toBe(true);
  });
});

describe("bounded table navigation preserves authored rows", () => {
  for (const prefix of prefixes) {
    it(`skips delimiter-like body rows and keeps escaped pipes in ${JSON.stringify(prefix)}`, () => {
      const next = continuation(prefix);
      const text =
        "Before\n\n" +
        prefix +
        "| A\\|A | 🙂 |\n" +
        next +
        "| --- | --- |\n" +
        next +
        "| --- | --- |\n" +
        next +
        "| short |\n" +
        next +
        "|  | tail |\n\nAfter";
      const state = parsed(text),
        first = text.indexOf("A\\|A"),
        emoji = text.indexOf("🙂"),
        short = text.indexOf("short"),
        tail = text.indexOf("tail"),
        empty = state.doc.lineAt(tail).from + next.length + 2;
      expect(getTableCellTarget(state, first + 2, 1)).toEqual({
        anchor: emoji,
      });
      expect(getTableCellTarget(state, emoji, 1)).toEqual({ anchor: short });
      expect(getTableCellTarget(state, short, -1)).toEqual({ anchor: emoji });
      expect(getTableCellTarget(state, short, 1)).toEqual({ anchor: empty });
      expect(getTableCellTarget(state, tail, -1)).toEqual({ anchor: empty });
      expect(getTableCellTarget(state, first, -1)).toBeNull();
      expect(state.doc.toString()).toBe(text);
    });
  }
  for (const prefix of ["", "> ", "- ", "> - "])
    for (const separator of ["\n", "\r\n"] as const)
      it(`appends the header width without scanning the body in ${JSON.stringify(prefix)}, ${JSON.stringify(separator)}`, () => {
        const text = document(prefix, 1000),
          state = parsed(text, separator),
          position = text.indexOf("right-999"),
          end = text.indexOf("\n\nAfter"),
          next = continuation(prefix),
          lines = vi.spyOn(state.doc, "line"),
          iterate = vi.spyOn(syntaxTree(state), "iterate");
        try {
          expect(getTableCellTarget(state, position, 1)).toEqual({
            anchor: end + next.length + 3,
            append: { from: end, insert: separator + next + "|  |  |" },
          });
          expect(lines.mock.calls.length).toBeLessThanOrEqual(1);
          expect(iterate.mock.calls.length).toBeLessThanOrEqual(2);
        } finally {
          vi.restoreAllMocks();
        }
        expect(state.doc.toString()).toBe(text);
      });
});
