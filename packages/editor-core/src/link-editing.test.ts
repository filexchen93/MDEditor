import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  prepareMarkdownLink,
  markdownLinkAtPosition,
  createMarkdownLinkEdit,
  createMarkdownLinkPaste,
  validateLinkSource,
} from "./link-editing.js";

function selected(text: string, from: number, to = from) {
  return createSourceEditorState({ text }).update({
    selection: { anchor: from, head: to },
  }).state;
}
describe("link editing", () => {
  it("pastes a single address around complete or interior inline formatting", () => {
    const url = "https://example.com/a(b)?x=1&y=2";
    const encoded = "<https://example.com/a(b)?x=1&amp;y=2>";
    for (const [text, from, to, result] of [
      ["# **中文**", 0, 8, `# [**中文**](${encoded})`],
      ["**甲乙丙丁**", 3, 5, `**甲[乙丙](${encoded})丁**`],
      ["原文", 0, 2, `[原文](${encoded})`],
    ] as const) {
      const state = selected(text, to, from);
      const transaction = createMarkdownLinkPaste(state, url);
      expect(transaction).not.toBeNull();
      expect(state.update(transaction!).newDoc.toString()).toBe(result);
    }
  });
  it("defers URL pasting when the selection cuts markup or includes a protected construct", () => {
    for (const [text, from, to] of [
      ["**格式**正文", 3, 8],
      ["**格式**正文", 1, 4],
      ["破损[标签", 0, 5],
      ["`代码`", 1, 3],
      ["$x+1$", 0, 5],
      ["[引用](https://example.org)", 1, 3],
      ["一\n二", 0, 3],
    ] as const)
      expect(
        createMarkdownLinkPaste(
          selected(text, from, to),
          "https://example.com",
        ),
      ).toBeNull();
  });
  it("keeps heading/list prefixes and rich selection labels outside the link syntax", () => {
    for (const prefix of ["# ", "- ", "> ", "- [ ] "]) {
      const text = `${prefix}**中文**`;
      const state = selected(text, 0, text.length);
      const target = prepareMarkdownLink(state)!;
      expect(target.label).toBe("中文");
      expect(
        state
          .update(createMarkdownLinkEdit(state, target, target.label, "#标题")!)
          .state.doc.toString(),
      ).toBe(`${prefix}[**中文**](#标题)`);
    }
  });
  it("rejects selections across existing links or table separators rather than nesting link syntax", () => {
    for (const text of [
      "前 [中文](章节.md) 后",
      "| 中文 | 文字 |\n| --- | --- |",
      "`代码` 正文",
    ]) {
      const state = selected(
        text,
        0,
        text.indexOf("\n") < 0 ? text.length : text.indexOf("\n"),
      );
      expect(prepareMarkdownLink(state)).toBeNull();
    }
  });
  it("edits an inline destination with parentheses and title without losing a rich label", () => {
    const state = selected(
      '前 [**中文🙂**](https://example.com/a_(b) "说明") 后',
      6,
    );
    const target = prepareMarkdownLink(state)!;
    expect(target.label).toBe("中文🙂");
    expect(target.source).toBe("https://example.com/a_(b)");
    expect(target.title).toBe("说明");
    const next = state.update(
      createMarkdownLinkEdit(state, target, target.label, "章节 one.md#标题")!,
    ).state;
    expect(next.doc.toString()).toBe(
      '前 [**中文🙂**](<章节 one.md#标题> "说明") 后',
    );
    expect(markdownLinkAtPosition(next, 6)?.source).toBe("章节 one.md#标题");
    expect(next.selection.main.head).toBe(next.doc.length - 2);
  });
  it("converts only the edited reference and retains the shared definition and other image/link", () => {
    for (const link of ["[文字][ref]", "[ref][]", "[ref]"]) {
      const text = `${link} [其他][ref] ![图片][ref]\n\n[ref]: <目标 one.md> '标题'`;
      const state = selected(text, 2);
      const target = prepareMarkdownLink(state)!;
      expect(target.referenceLabel).toBe("ref");
      expect(target.source).toBe("目标 one.md");
      const next = state.update(
        createMarkdownLinkEdit(state, target, target.label, "#新标题")!,
      ).state;
      expect(next.doc.toString()).toBe(
        `[${target.rawLabel}](#新标题 "标题")${text.slice(link.length)}`,
      );
    }
  });
  it("preserves unchanged reference syntax and keeps a shared destination when only its label changes", () => {
    const state = selected("[原文][]\n\n[原文]: <旧 one.md> '说明'", 2);
    const target = prepareMarkdownLink(state)!;
    expect(
      state
        .update(
          createMarkdownLinkEdit(state, target, target.label, target.source)!,
        )
        .state.doc.toString(),
    ).toBe(state.doc.toString());
    expect(
      state
        .update(createMarkdownLinkEdit(state, target, "新文字", target.source)!)
        .state.doc.toString(),
    ).toBe("[新文字][原文]\n\n[原文]: <旧 one.md> '说明'");
  });
  it("supports mail autolinks, selected URLs and escaped text in table cells", () => {
    const state = selected("<me@example.com>", 5);
    const target = prepareMarkdownLink(state)!;
    expect(target.source).toBe("mailto:me@example.com");
    expect(
      state
        .update(
          createMarkdownLinkEdit(
            state,
            target,
            target.label,
            target.source,
            true,
          )!,
        )
        .state.doc.toString(),
    ).toBe("me@example.com");
    const urlState = selected("https://example.com", 0, 19);
    expect(prepareMarkdownLink(urlState)?.source).toBe("https://example.com");
    const table = selected("| 名称 |\n| --- |\n| 中文 |", 17, 19);
    const insertion = prepareMarkdownLink(table)!;
    const next = table.update(
      createMarkdownLinkEdit(table, insertion, "中[文]|🙂", "章节(一).md")!,
    ).state;
    expect(next.doc.toString()).toContain("[中\\[文\\]\\|🙂](<章节(一).md>)");
  });
  it("keeps rich labels when removing a link and rejects stale or read-only edits", () => {
    const state = selected("[**中文**](旧.md)", 4);
    const target = prepareMarkdownLink(state)!;
    expect(
      state
        .update(
          createMarkdownLinkEdit(
            state,
            target,
            target.label,
            target.source,
            true,
          )!,
        )
        .state.doc.toString(),
    ).toBe("**中文**");
    const changed = state.update({
      changes: { from: 0, to: state.doc.length, insert: "新正文" },
    }).state;
    expect(createMarkdownLinkEdit(changed, target, "文字", "新.md")).toBeNull();
    expect(
      createMarkdownLinkEdit(
        createSourceEditorState({ text: state.doc.toString(), readOnly: true }),
        target,
        "文字",
        "新.md",
      ),
    ).toBeNull();
    for (const text of [
      "`代码`",
      "![图片](pic.png)",
      "```\ncode\n```",
      "first\nsecond",
    ]) {
      expect(
        prepareMarkdownLink(
          selected(text, 2, text.includes("second") ? text.length : 2),
        ),
      ).toBeNull();
    }
  });

  it("removes a multiline link without rewriting its unchanged label", () => {
    const state = selected("前 [**第一行**\n第二行](./说明.md) 后", 5);
    const target = prepareMarkdownLink(state)!;
    expect(target.label).toBe("第一行\n第二行");
    const transaction = createMarkdownLinkEdit(
      state,
      target,
      target.label,
      target.source,
      true,
    );
    expect(transaction).not.toBeNull();
    expect(state.update(transaction!).newDoc.toString()).toBe(
      "前 **第一行**\n第二行 后",
    );
  });
  it("validates complete addresses and rejects encoded active schemes and controls", () => {
    for (const source of [
      "https://example.com/a?q=1&b=2",
      "mailto:a@b.com",
      "#中文标题",
      "../中文 one.md",
      "章节(一).md",
    ])
      expect(validateLinkSource(source)).toBeNull();
    for (const source of [
      "",
      "https://",
      "http:foo",
      "javascript:alert(1)",
      "javascript&#58;alert(1)",
      "data:text/html,hi",
      "mailto:",
      "tel:123",
      "章节\n.md",
      "<目标>",
    ])
      expect(validateLinkSource(source)).not.toBeNull();
  });
});
