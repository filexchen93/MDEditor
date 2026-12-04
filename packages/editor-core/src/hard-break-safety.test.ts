import { describe, expect, it } from "vitest";
import { EditorSelection } from "@codemirror/state";
import { undo } from "@codemirror/commands";
import { Marked } from "marked";
import {
  createMarkdownMarkedExtension,
  defaultMarkdownProfile,
} from "@mdeditor/markdown";
import {
  createSourceEditorState,
  collectDocumentOutline,
  headingPositionForFragment,
} from "./source-editor.js";
import { createHardBreakTransaction } from "./hard-break.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { runMarkdownFormat } from "./formatting.js";
import type { EditorView } from "@codemirror/view";
import { dispatchEditorTransactions } from "./selection-history.js";
import { caretStyleFlags, typingStyleState } from "./typing-style.js";

function html(source: string) {
  const parser = new Marked({ async: false });
  parser.use(createMarkdownMarkedExtension(source, defaultMarkdownProfile));
  return parser.parse(source) as string;
}
function selected(text: string, from = text.indexOf("RIGHT"), to = from) {
  const initial = createSourceEditorState({ text, mode: "hybrid" });
  return initial.update({ selection: EditorSelection.single(from, to) }).state;
}
describe("hard break source and semantic safety", () => {
  it.each(["## LEFT RIGHT", "LEFT RIGHT\n---"])(
    "keeps outline and old/new fragment targets consistent: %s",
    (text) => {
      const state = selected(text);
      const spec = createHardBreakTransaction(state);
      expect(spec).not.toBeNull();
      const next = state.update(spec!).state;
      expect(collectDocumentOutline(next)[0]!.text).toBe("LEFT RIGHT");
      const from = collectDocumentOutline(next)[0]!.from;
      expect(headingPositionForFragment(next, "left-right")).toBe(from);
      expect(headingPositionForFragment(next, "left-br-right")).toBe(from);
      const output = html(next.doc.toString());
      expect(output).toContain('id="md-heading-left-right"');
      expect(output).toContain('id="md-heading-left-br-right"');
    },
  );
  it("retains typing style through the real history acknowledgement, but clears it on user selection", () => {
    let state = selected("**LEFT RIGHT**");
    const spec = createHardBreakTransaction(state);
    expect(spec).not.toBeNull();
    const transaction = state.update(spec!);
    const view = {
      get state() {
        return state;
      },
      update(transactions: (typeof transaction)[]) {
        state = transactions.at(-1)!.state;
      },
      dispatch(spec: Parameters<typeof state.update>[0]) {
        state = state.update(spec).state;
      },
    } as unknown as EditorView;
    dispatchEditorTransactions([transaction], view);
    expect(caretStyleFlags(state, state.selection.main.head) & 1).toBe(1);
    state = state.update({
      selection: state.selection,
      userEvent: "select.pointer",
    }).state;
    expect(state.field(typingStyleState).intents).toEqual([]);
  });
  for (const breaks of [false, true])
    it.each(["LEFT", "**LEFT**", "> LEFT", "- LEFT"])(
      `keeps a trailing break on continued input, soft=${breaks}: %s`,
      (text) => {
        const state = selected(text, text.length);
        const spec = createHardBreakTransaction(state);
        expect(spec).not.toBeNull();
        const after = state.update(spec!).state;
        const at = after.selection.main.head;
        const continued = after
          .update({ changes: { from: at, insert: "RIGHT" } })
          .state.doc.toString();
        const parser = new Marked({ async: false, breaks });
        const output = parser.parse(continued) as string;
        expect(output.match(/<br\s*\/?\s*>/gu)).toHaveLength(1);
        expect(output.replace(/<[^>]*>/gu, "")).toContain("RIGHT");
        expect(output).not.toContain("\\");
      },
    );
  for (const breaks of [false, true])
    it.each([
      "**LEFT RIGHT**",
      "> LEFT RIGHT",
      "- LEFT RIGHT",
      "**LEFT\nRIGHT**",
      "> **LEFT**\n> RIGHT",
      "- LEFT\n  RIGHT",
    ])(
      `creates one exported break with soft-line preference=${breaks}: %s`,
      (text) => {
        const line = text.indexOf("\n");
        const at = line >= 0 ? line : text.indexOf("RIGHT");
        const state = selected(text, at);
        const spec = createHardBreakTransaction(state);
        expect(spec).not.toBeNull();
        const source = state.update(spec!).state.doc.toString();
        const parser = new Marked({ async: false, breaks });
        parser.use(
          createMarkdownMarkedExtension(source, defaultMarkdownProfile),
        );
        const output = parser.parse(source) as string;
        const before = new Marked({ async: false, breaks }).parse(
          text,
        ) as string;
        expect(output.match(/<p>/gu)?.length ?? 0).toBe(
          before.match(/<p>/gu)?.length ?? 0,
        );
        expect(output.match(/<br\s*\/?\s*>/gu)).toHaveLength(1);
        expect(output).toContain("RIGHT");
        if (text.startsWith(">"))
          expect(output.match(/<blockquote>/gu)).toHaveLength(1);
        if (text.startsWith("-"))
          expect(output.match(/<li>/gu)).toHaveLength(1);
      },
    );
  it.each([
    "**LEFT RIGHT** 中文",
    '[**LEFT RIGHT**](one.md "title")',
    "> - [x] **LEFT RIGHT**",
    "## **LEFT RIGHT**",
    "| A |\n| --- |\n| **LEFT RIGHT** |",
  ])("keeps both original styles: %s", (text) => {
    const state = selected(text),
      spec = createHardBreakTransaction(state);
    expect(spec).not.toBeNull();
    const output = html(state.update(spec!).state.doc.toString());
    expect(output).toMatch(/<strong>LEFT\s*<\/strong>/u);
    expect(output).toContain("<strong>RIGHT</strong>");
    expect(output).toContain("<br>");
  });
  it("retains a real footnote definition and its reference", () => {
    const text = "ref[^n]\n\n[^n]: LEFT RIGHT";
    const state = selected(text);
    const spec = createHardBreakTransaction(state);
    expect(spec).not.toBeNull();
    const output = html(state.update(spec!).state.doc.toString());
    expect(output).toContain('class="md-footnotes"');
    expect(output).toContain("<p>LEFT<br>RIGHT</p>");
    expect(output).not.toContain("[^n]:");
  });
  it("preserves CRLF, Unicode and independent cursors through undo", () => {
    const text = "甲🙂 LEFT RIGHT\r\n\r\n乙 LEFT RIGHT";
    const initial = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    });
    const raw = initial.doc.toString();
    const state = initial.update({
      selection: EditorSelection.create(
        [
          EditorSelection.cursor(raw.indexOf("RIGHT")),
          EditorSelection.cursor(raw.lastIndexOf("RIGHT")),
        ],
        1,
      ),
    }).state;
    const spec = createHardBreakTransaction(state);
    expect(spec).not.toBeNull();
    let next = state.update(spec!).state;
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges).toHaveLength(2);
    expect(html(next.doc.toString()).match(/<br>/gu)).toHaveLength(2);
    expect(next.sliceDoc().replaceAll("\r\n", "")).not.toContain("\n");
    expect(next.sliceDoc()).toContain("甲🙂");
    expect(
      undo({
        state: next,
        dispatch: (tr) => {
          next = tr.state;
        },
      }),
    ).toBe(true);
    expect(next.sliceDoc()).toBe(text);
    expect(next.selection.eq(state.selection)).toBe(true);
  });
  it("replaces a complete selected paragraph without losing the following document", () => {
    const state = selected("LEFT RIGHT\n\nTAIL", 0, 10),
      spec = createHardBreakTransaction(state);
    expect(spec).not.toBeNull();
    const next = state.update(spec!).state;
    expect(html(next.doc.toString())).toContain("TAIL");
    expect(html(next.doc.toString())).toContain("<br>");
  });
  it("agrees on availability and rejects read-only and active composition", () => {
    const state = selected("LEFT RIGHT");
    expect(getMarkdownFormattingContext(state).hardBreak).toBe(true);
    const locked = createSourceEditorState({
      text: "LEFT RIGHT",
      mode: "hybrid",
      readOnly: true,
    });
    expect(getMarkdownFormattingContext(locked).hardBreak).toBe(false);
    expect(createHardBreakTransaction(locked)).toBeNull();
    let dispatched = false;
    expect(
      runMarkdownFormat("hardBreak")({
        state,
        composing: true,
        dispatch: () => {
          dispatched = true;
        },
      } as unknown as EditorView),
    ).toBe(false);
    expect(dispatched).toBe(false);
  });
});
