import { describe, expect, it } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { undo, redo } from "@codemirror/commands";
import { Marked } from "marked";
import {
  createMarkdownMarkedExtension,
  createMarkdownProfile,
} from "@mdeditor/markdown";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownFormattingTransaction,
  type MarkdownFormatCommand,
} from "./formatting.js";
import { getMarkdownFormattingContext } from "./formatting-context.js";
import { markdownLinkAtPosition, prepareMarkdownLink } from "./link-editing.js";
import {
  prepareMarkdownFootnote,
  readMarkdownFootnotes,
} from "./footnote-editing.js";
import { createMarkdownFootnoteNavigation } from "./footnote-navigation.js";
import { collectProgressiveDecorations } from "./progressive-rendering.js";
import { footnoteMarkers, footnoteMarkerAt } from "./footnote-markers.js";
import { dispatchEditorTransactions } from "./selection-history.js";

function select(
  text: string,
  anchor = 0,
  head = text.indexOf("\n") < 0 ? text.length : text.indexOf("\n"),
  profile?: ReturnType<typeof createMarkdownProfile>,
) {
  const state = createSourceEditorState({
    text,
    markdownProfile: profile,
  }).update({
    selection: EditorSelection.single(anchor, head),
  }).state;
  expect(ensureSyntaxTree(state, state.doc.length, 1000)).not.toBeNull();
  return state;
}
function format(state: EditorState, command: MarkdownFormatCommand) {
  return state.update(createMarkdownFormattingTransaction(state, command))
    .state;
}
function html(source: string) {
  const parser = new Marked({ async: false, gfm: true });
  parser.use(createMarkdownMarkedExtension(source));
  return parser.parse(source) as string;
}

describe("footnotes and inline formatting", () => {
  for (const definition of ["", "\n\n[^来源]: **注释内容**"])
    it.each([
      ["bold", "**", "strong"],
      ["italic", "*", "em"],
      ["strikethrough", "~~", "del"],
      ["inlineCode", "`", "code"],
    ] as const)(
      "keeps resolved/unresolved identifiers during %s: " + Boolean(definition),
      (command, mark, tag) => {
        const state = format(select("正文[^来源]" + definition), command);
        expect(state.doc.toString()).toBe(
          `${mark}正文${mark}[^来源]${definition}`,
        );
        expect(html(state.doc.toString())).toContain(`<${tag}>正文</${tag}>`);
        if (definition)
          expect(html(state.doc.toString())).toContain('class="md-footnotes"');
        expect(getMarkdownFormattingContext(state).active[command]).toBe(true);
        expect(getMarkdownFormattingContext(state).active.link).toBe(false);
      },
    );

  for (const command of [
    "bold",
    "italic",
    "strikethrough",
    "inlineCode",
    "clearStyles",
    "link",
  ] as const)
    for (const resolved of [false, true])
      it(`leaves a partial identifier unchanged: ${command}, resolved=${resolved}`, () => {
        const source = "正文[^来源]" + (resolved ? "\n\n[^来源]: 内容" : "");
        const state = select(source, 5, 6);
        const next = format(state, command);
        expect(next.doc.toString()).toBe(source);
        expect(next.selection.eq(state.selection)).toBe(true);
        expect(getMarkdownFormattingContext(state).active[command]).toBeFalsy();
      });

  it("preserves shared references, nested containers and table punctuation", () => {
    const source =
      "> - 正文[^A] 再次[^A]\n\n| H | N |\n| --- | --- |\n| 单元[^A] | 保留 |\n\n[^A]: 内容";
    const next = format(select(source, 0, source.indexOf("\n\n[^A]")), "bold");
    expect(next.doc.toString()).toBe(
      "> - **正文**[^A] **再次**[^A]\n\n| **H** | **N** |\n| --- | --- |\n| **单元**[^A] | **保留** |\n\n[^A]: 内容",
    );
  });

  it("clears prose styles while retaining unselected inherited styles on a marker", () => {
    const source = "**AB[^1]CD**\n\n[^1]: 原文";
    expect(format(select(source, 2, 4), "clearStyles").doc.toString()).toBe(
      "AB<!---->**[^1]CD**\n\n[^1]: 原文",
    );
    expect(format(select(source, 2, 8), "clearStyles").doc.toString()).toBe(
      "AB<!---->**[^1]CD**\n\n[^1]: 原文",
    );
  });

  it("protects an unselected reference on another line of an enclosing style", () => {
    const source = "**AB\nCD[^a]**\n\n[^a]: 原文";
    const next = format(select(source, 2, 4), "clearStyles");
    expect(next.doc.toString()).toContain("[^a]");
    expect(html(next.doc.toString())).toContain('class="md-footnote-ref"');
    expect(html(next.doc.toString())).toContain("<strong>CD");
  });

  it("keeps reverse selection across a reference available for replacement and undo/redo", () => {
    const source = "正文[^来源]\n\n[^来源]: 内容";
    let current = select(source, source.indexOf("\n"), 0);
    const original = current.selection;
    const view = {
      get state() {
        return current;
      },
      update(transactions: readonly Transaction[]) {
        current = transactions.at(-1)!.state;
      },
      dispatch(spec: TransactionSpec) {
        dispatchEditorTransactions([current.update(spec)], view);
      },
    } as unknown as EditorView;
    view.dispatch(createMarkdownFormattingTransaction(current, "bold"));
    const changed = current.doc.toString();
    expect(changed).toBe("**正文**[^来源]\n\n[^来源]: 内容");
    expect(current.selection.main.anchor).toBeGreaterThan(
      current.selection.main.head,
    );
    expect(
      current.sliceDoc(current.selection.main.from, current.selection.main.to),
    ).toContain("[^来源]");
    expect(undo(view)).toBe(true);
    expect(current.doc.toString()).toBe(source);
    expect(current.selection.eq(original)).toBe(true);
    expect(redo(view)).toBe(true);
    expect(current.doc.toString()).toBe(changed);
    const replaced = current.update(current.replaceSelection("新正文")).state;
    expect(replaced.doc.toString()).not.toContain("新正文[^来源]");
    expect(replaced.doc.toString()).toContain("\n\n[^来源]: 内容");
  });

  it("preserves independent multi selections, including partial unresolved markers", () => {
    const source = "甲[^a] 乙[^b]";
    const state = select(source).update({
      selection: EditorSelection.create([
        EditorSelection.range(0, 3),
        EditorSelection.range(6, source.length),
      ]),
    }).state;
    const next = format(state, "bold");
    expect(next.doc.toString()).toBe("**甲**[^a] **乙**[^b]");
    expect(next.selection.ranges).toHaveLength(2);
  });

  it.each(["[^a]", "[^a](local.md)", '[^a](local.md "title")'])(
    "does not activate or edit a footnote as a file link: %s",
    (ref) => {
      const source = `正文${ref}\n\n[^a]: 内容`;
      for (const at of [3, source.indexOf("\n") - 1]) {
        expect(markdownLinkAtPosition(select(source, at, at), at)).toBeNull();
        expect(
          getMarkdownFormattingContext(select(source, at, at)).active.link,
        ).toBe(false);
      }
      const state = select(source, 3, 3);
      expect(prepareMarkdownLink(state)).toBeNull();
      expect(prepareMarkdownFootnote(state)?.identifier).toBe("a");
      expect(format(select(source), "link").doc.toString()).toBe(source);
    },
  );

  it("formats literal bracket text and ordinary links when footnotes are disabled", () => {
    const profile = createMarkdownProfile({ footnotes: false });
    const source = "正文[^a](local.md)";
    const state = select(source, 0, source.length, profile);
    expect(markdownLinkAtPosition(state, 5)?.source).toBe("local.md");
    expect(footnoteMarkers(state, 0, source.length)).toEqual([]);
    expect(format(state, "bold").doc.toString()).toContain(
      "[**^a**](local.md)",
    );
  });

  it("keeps escaped caret labels as ordinary links", () => {
    const source = "正文[\\^a](local.md)";
    const state = select(source, 5, 5);
    expect(markdownLinkAtPosition(state, 5)?.source).toBe("local.md");
    expect(getMarkdownFormattingContext(state).active.link).toBe(true);
    expect(footnoteMarkers(state, 0, source.length)).toEqual([]);
  });

  it.each([
    "`[^a]`",
    "$[^a]$",
    "![^a](image.png)",
    "[链接](path/[^a])",
    "[链接[^a]](path)",
    '[链接](path "[^a]")',
    "<https://host/[^a]>",
    "\\[^a]",
    "```\n[^a]\n```",
    "---\nnote: '[^a]'\n---\n正文",
  ])("does not classify literal content as a reference: %s", (source) => {
    const state = select(source, 0, source.length);
    expect(footnoteMarkers(state, 0, source.length)).toEqual([]);
  });

  it.each(["![图[^a]](pic.png)", "[链接[^a]](path)"])(
    "keeps index, navigation and preview literal in %s",
    (prefix) => {
      const source = `${prefix}，正文[^real]\n\n[^a]: 文字说明\n\n[^real]: 有效脚注`;
      const at = source.indexOf("[^a]") + 2;
      const state = select(source, at, at);
      expect(
        readMarkdownFootnotes(state)?.references.map(
          (reference) => reference.identifier,
        ),
      ).toEqual(["real"]);
      expect(createMarkdownFootnoteNavigation(state)).toBeNull();
      expect(
        collectProgressiveDecorations(state)
          .filter(
            (spec) =>
              spec.kind === "extension-preview" &&
              spec.extension?.kind === "footnote-reference",
          )
          .map((spec) => spec.extension!.identifier),
      ).toEqual(["real"]);
    },
  );

  it("does not arm a typing style inside a label but allows typing after it", () => {
    const source = "正文[^来源]\n\n[^来源]: 内容";
    const inside = format(select(source, 5, 5), "bold");
    expect(
      inside
        .update({
          changes: { from: 5, insert: "X" },
          selection: { anchor: 6 },
          userEvent: "input.type",
        })
        .state.doc.toString(),
    ).toBe("正文[^来X源]\n\n[^来源]: 内容");
    const at = source.indexOf("\n");
    const outside = format(select(source, at, at), "bold");
    expect(
      outside
        .update({
          changes: { from: at, insert: "X" },
          selection: { anchor: at + 1 },
          userEvent: "input.type",
        })
        .state.doc.toString(),
    ).toBe("正文[^来源]**X**\n\n[^来源]: 内容");
  });

  it("rejects invalid marker lookup positions", () => {
    const state = select("正文[^a]");
    expect(footnoteMarkerAt(state, -1)).toBeNull();
    expect(footnoteMarkerAt(state, state.doc.length + 1)).toBeNull();
  });
});
