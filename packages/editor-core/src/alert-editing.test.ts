import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownAlertEdit,
  prepareMarkdownAlert,
} from "./alert-editing.js";

function source(text: string, anchor = 0, head = anchor) {
  return createSourceEditorState({ text }).update({
    selection: { anchor, head },
  }).state;
}

describe("GitHub-style alert authoring", () => {
  it("keeps the document's CRLF line separators when wrapping a selection", () => {
    const original = createSourceEditorState({
      text: "前文\r\n\r\n下一段",
      lineSeparator: "\r\n",
    });
    const selected = original.update({
      selection: { anchor: 0, head: original.doc.length },
    }).state;
    const result = selected.update(
      createMarkdownAlertEdit(selected, "note")!,
    ).state;
    expect(result.sliceDoc(0, result.doc.length)).toBe(
      "> [!NOTE]\r\n> 前文\r\n>\r\n> 下一段",
    );
  });
  it("keeps reverse selection direction when wrapping whole paragraphs", () => {
    const text = "# 上文\n正文 **内容**\n\n第二段\n\n# 下文";
    const original = source(
      text,
      text.indexOf("二段") + 1,
      text.indexOf("内容"),
    );
    const after = original.update(
      createMarkdownAlertEdit(original, "important")!,
    ).state;
    expect(after.doc.toString()).toBe(
      "# 上文\n\n> [!IMPORTANT]\n> 正文 **内容**\n>\n> 第二段\n\n# 下文",
    );
    expect(after.selection.main.anchor).toBe(
      after.doc.toString().indexOf("二段") + 1,
    );
    expect(after.selection.main.head).toBe(
      after.doc.toString().indexOf("内容"),
    );
  });

  it("converts an ordinary quote without nesting and makes lazy continuations explicit", () => {
    const text = "> 引用正文\n没有重复写引用标记\n\n尾段";
    const original = source(
      text,
      text.indexOf("正文"),
      text.indexOf("重复") + 2,
    );
    expect(
      original
        .update(createMarkdownAlertEdit(original, "tip")!)
        .newDoc.toString(),
    ).toBe("> [!TIP]\n> 引用正文\n> 没有重复写引用标记\n\n尾段");
  });

  it("changes only the recognized marker and excludes the lazy prose after the alert", () => {
    const text = "  > [!note]  \n  > **原内容**\n后续普通文字";
    const original = source(text, text.indexOf("内容"));
    expect(prepareMarkdownAlert(original)?.operation).toBe("edit");
    expect(
      original
        .update(createMarkdownAlertEdit(original, "caution")!)
        .newDoc.toString(),
    ).toBe(text.replace("note", "CAUTION"));
    expect(
      prepareMarkdownAlert(source(text, text.indexOf("普通文字")))?.operation,
    ).toBe("insert");
  });

  it("leaves a literal marker inside code and protects templates and definitions", () => {
    const fenced = "```text\n> [!WARNING]\n```\n\n后文";
    expect(
      prepareMarkdownAlert(source(fenced, fenced.indexOf("WARNING")))
        ?.operation,
    ).toBe("insert");
    const unclosed = "```text\n> [!TIP]";
    expect(prepareMarkdownAlert(source(unclosed, unclosed.length))).toBeNull();
    for (const definition of [
      "---\ntitle: 文档\n---",
      "[ref]: https://example.test",
      "[^note]: 原始脚注",
    ])
      expect(
        prepareMarkdownAlert(source(definition, 0, definition.length)),
      ).toBeNull();
  });
});
