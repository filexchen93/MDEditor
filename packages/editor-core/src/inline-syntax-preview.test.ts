import { EditorSelection } from "@codemirror/state";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { describe, expect, it } from "vitest";

import { createSourceEditorState } from "./source-editor.js";
import {
  collectProgressiveDecorations,
  isProgressiveSyntaxActive,
} from "./progressive-rendering.js";

const stateFor = (text: string) =>
  createSourceEditorState({ text, mode: "hybrid" }).update({
    selection: { anchor: text.length },
  }).state;
const syntaxFor = (text: string) =>
  collectProgressiveDecorations(stateFor(text)).filter(
    (spec) => spec.kind === "syntax",
  );

describe("literal punctuation and link title previews", () => {
  for (const body of [
    "中文 \\*星号\\_下划线\\[括号\\] 🙂",
    "**中文 \\*星号\\_下划线**",
    "# 标题 \\*星号",
    "- 列表 \\*星号",
    "> 引用 \\*星号",
    '[中文 \\*星号](one.md "说明")',
  ]) {
    it(`hides only valid escape prefixes in ${body}`, () => {
      const text = `${body}\n\n尾段`;
      const state = stateFor(text);
      const escapes = syntaxFor(text).filter(
        (spec) => spec.syntax?.source === "\\",
      );
      expect(escapes.map(({ from }) => from)).toEqual(
        [...body.matchAll(/\\/gu)].map((match) => match.index),
      );
      expect(
        escapes.every(
          (spec) =>
            spec.to === spec.from + 1 &&
            spec.syntax?.ownerFrom === spec.from &&
            spec.syntax.ownerTo === spec.to + 1 &&
            !isProgressiveSyntaxActive(state, spec),
        ),
      ).toBe(true);
      expect(state.sliceDoc()).toBe(text);
    });
  }

  for (const title of ['"中文说明"', "'中文说明'", "(中文说明)"]) {
    it(`hides link titles and their preceding whitespace: ${title}`, () => {
      const text = `[**中文**](one.md   ${title})\n\n尾段`;
      const state = stateFor(text);
      const titleSyntax = syntaxFor(text).find((spec) =>
        spec.syntax?.source.includes("中文说明"),
      );
      expect(titleSyntax?.syntax?.source).toBe(`   ${title}`);
      expect(titleSyntax?.syntax?.ownerFrom).toBe(0);
      expect(titleSyntax?.syntax?.ownerTo).toBe(text.indexOf("\n"));
      expect(titleSyntax?.from).toBe(text.indexOf("one.md") + 6);
      expect(titleSyntax).toBeDefined();
      if (titleSyntax) {
        expect(isProgressiveSyntaxActive(state, titleSyntax)).toBe(false);
        const active = state.update({ selection: { anchor: 4 } }).state;
        expect(isProgressiveSyntaxActive(active, titleSyntax)).toBe(true);
      }
      expect(state.sliceDoc()).toBe(text);
    });
  }

  it("reveals escapes only at their own literal and for overlapping selections", () => {
    const text = "中文 \\*星号 和 \\_下划线\n\n尾段";
    const state = stateFor(text);
    const escapes = syntaxFor(text).filter(
      (spec) => spec.syntax?.source === "\\",
    );
    expect(escapes).toHaveLength(2);
    const first = escapes[0];
    const second = escapes[1];
    if (!first || !second) throw new Error("Missing escape previews");
    const active = state.update({
      selection: { anchor: first.from + 1 },
    }).state;
    expect(isProgressiveSyntaxActive(active, first)).toBe(true);
    expect(isProgressiveSyntaxActive(active, second)).toBe(false);
    const selected = state.update({
      selection: EditorSelection.create([
        EditorSelection.range(first.from, first.to + 1),
        EditorSelection.cursor(second.from + 1),
      ]),
    }).state;
    expect(
      escapes.every((spec) => isProgressiveSyntaxActive(selected, spec)),
    ).toBe(true);
  });

  it("leaves non-escapes, inline code, fenced code and image URLs literal", () => {
    const text = [
      "普通 \\a \\中文 \\🙂",
      "",
      "`\\*代码`",
      "",
      "```text",
      "\\*代码",
      "```",
      "",
      '![图片](assets/\\*图.png "标题")',
      "",
      "尾段",
    ].join("\n");
    expect(
      syntaxFor(text).filter((spec) => spec.syntax?.source === "\\"),
    ).toEqual([]);
    expect(stateFor(text).sliceDoc()).toBe(text);
  });

  it("keeps mathematical source escapes visible when their formula is active", () => {
    const text = "正文 $a\\*b$\n\n$$\na\\*b\n$$\n\n尾段";
    expect(
      syntaxFor(text).filter((spec) => spec.syntax?.source === "\\"),
    ).toEqual([]);
    const profile = createMarkdownProfile({
      inlineMath: false,
      blockMath: false,
    });
    const state = createSourceEditorState({
      text,
      mode: "hybrid",
      markdownProfile: profile,
    });
    const portable = collectProgressiveDecorations(
      state,
      0,
      state.doc.length,
      profile,
    );
    expect(
      portable.filter((spec) => spec.syntax?.source === "\\"),
    ).toHaveLength(2);
  });

  it("clips syntax ranges without losing their owners or the escaped literal", () => {
    const text = '[中文 \\*](one.md "标题")\n\n尾段';
    const state = stateFor(text);
    const at = text.indexOf("\\");
    const clipped = collectProgressiveDecorations(state, at, at + 1).filter(
      (spec) => spec.syntax?.source === "\\",
    );
    expect(clipped).toHaveLength(1);
    expect(clipped[0]?.syntax).toMatchObject({
      ownerFrom: at,
      ownerTo: at + 2,
    });
    expect(
      collectProgressiveDecorations(state, at + 1, at + 2).filter(
        (spec) => spec.syntax?.source === "\\",
      ),
    ).toEqual([]);
  });

  it("splits multiline title previews at source line boundaries", () => {
    const text = '[中文](one.md\n  "第一行\n第二行")\n\n尾段';
    const titles = syntaxFor(text).filter((spec) =>
      spec.syntax?.source.includes("行"),
    );
    expect(titles.map((spec) => spec.syntax?.source)).toEqual([
      '  "第一行',
      '第二行"',
    ]);
    expect(titles.every((spec) => !spec.syntax?.source.includes("\n"))).toBe(
      true,
    );
  });
});
