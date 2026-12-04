import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownImageEdit,
  markdownImageAtPosition,
} from "./image-editing.js";

describe("local image editing", () => {
  it("saves image width and alignment in local HTML, preserves CRLF/title and edits the result again", () => {
    const source =
      '# 图片\r\n\r\n![原图](assets/old.png "原始标题")\r\n\r\n后文 **粗体**';
    const state = createSourceEditorState({
      text: source,
      lineSeparator: "\r\n",
    });
    const target = markdownImageAtPosition(state, source.indexOf("原图"))!;
    expect(target.canAlign).toBe(true);
    const transaction = createMarkdownImageEdit(
      state,
      target,
      '中文 "图"',
      undefined,
      "current",
      { width: "320", alignment: "center" },
    )!;
    const next = state.update(transaction).state;
    expect(next.sliceDoc()).toBe(
      '# 图片\r\n\r\n<p align="center"><img src="assets/old.png" alt="中文 &quot;图&quot;" title="原始标题" width="320"></p>\r\n\r\n后文 **粗体**',
    );
    const html = markdownImageAtPosition(next, target.from + 4)!;
    expect(html.format).toBe("html");
    expect(html.alt).toBe('中文 "图"');
    expect(html.presentation).toEqual({ width: "320", alignment: "center" });
    const updated = next.update(
      createMarkdownImageEdit(next, html, "新图", "assets/new.png", "current", {
        width: "50%",
        alignment: "right",
      })!,
    ).state;
    expect(updated.sliceDoc()).toContain(
      '<p align="right"><img src="assets/new.png" alt="新图" title="原始标题" width="50%"></p>',
    );
    expect(updated.sliceDoc()).toContain("\r\n\r\n后文 **粗体**");
  });
  it("resizes inline images without adding a paragraph and refuses block alignment there", () => {
    const state = createSourceEditorState({ text: "前文 ![图](old.png) 后文" });
    const target = markdownImageAtPosition(state, 6)!;
    expect(target.canAlign).toBe(false);
    expect(
      createMarkdownImageEdit(state, target, "图", undefined, "current", {
        width: "40%",
        alignment: "center",
      }),
    ).toBeNull();
    const next = state.update(
      createMarkdownImageEdit(state, target, "图", undefined, "current", {
        width: "40%",
        alignment: "default",
      })!,
    ).state;
    expect(next.sliceDoc()).toBe(
      '前文 <img src="old.png" alt="图" width="40%"> 后文',
    );
    expect(
      markdownImageAtPosition(next, target.from + 4)?.presentation.width,
    ).toBe("40%");
  });
  it("does not decode an existing HTML image URL twice when changing width", () => {
    const source = '<img src="assets/a&amp;amp;b.png" alt="图" width="200">';
    const state = createSourceEditorState({ text: source });
    const target = markdownImageAtPosition(state, 8)!;
    expect(target.source).toBe("assets/a&amp;b.png");
    const next = state.update(
      createMarkdownImageEdit(state, target, "图", undefined, "current", {
        width: "300",
        alignment: "default",
      })!,
    ).state;
    expect(next.sliceDoc()).toBe(source.replace('width="200"', 'width="300"'));
  });
  it("keeps embedded images larger than a small preview fragment editable after resizing", () => {
    const url = `data:image/png;base64,${"A".repeat(200_000)}`;
    const state = createSourceEditorState({ text: `![图](${url})` });
    const target = markdownImageAtPosition(state, 3)!;
    const next = state.update(
      createMarkdownImageEdit(state, target, "图", undefined, "current", {
        width: "320",
        alignment: "center",
      })!,
    ).state;
    const restored = markdownImageAtPosition(next, 10)!;
    expect(restored.source).toBe(url);
    expect(restored.presentation).toEqual({
      width: "320",
      alignment: "center",
    });
  });
  it("keeps following Markdown outside a newly sized first-line HTML image", () => {
    const state = createSourceEditorState({
      text: "![图](old.png)\r\n后文 **粗体**",
      lineSeparator: "\r\n",
    });
    const target = markdownImageAtPosition(state, 3)!;
    const next = state.update(
      createMarkdownImageEdit(state, target, "图", undefined, "current", {
        width: "200",
        alignment: "default",
      })!,
    ).state;
    expect(next.sliceDoc()).toBe(
      '<img src="old.png" alt="图" width="200">\r\n\r\n后文 **粗体**',
    );
  });
  it("detaches only the resized shared image and retains the shared title and other uses", () => {
    const source =
      '![一][shared]\n\n![二][shared]\n\n[shared]: <old.png> "共享标题"';
    const state = createSourceEditorState({ text: source });
    const target = markdownImageAtPosition(state, 3)!;
    const layout = { width: "300", alignment: "default" } as const;
    expect(
      createMarkdownImageEdit(
        state,
        target,
        "一",
        undefined,
        "definition",
        layout,
      ),
    ).toBeNull();
    const next = state.update(
      createMarkdownImageEdit(
        state,
        target,
        "一",
        undefined,
        "current",
        layout,
      )!,
    ).state;
    expect(next.sliceDoc()).toBe(
      '<img src="old.png" alt="一" title="共享标题" width="300">\n\n![二][shared]\n\n[shared]: <old.png> "共享标题"',
    );
  });
  it("rejects invalid sizes, unsupported HTML and stale presentation edits", () => {
    const state = createSourceEditorState({ text: "![图](old.png)" });
    const target = markdownImageAtPosition(state, 3)!;
    for (const width of [
      "0",
      "-1",
      "10001",
      "101%",
      "3.5",
      "01",
      "NaN",
      '10" onerror="alert(1)',
    ]) {
      expect(
        createMarkdownImageEdit(state, target, "图", undefined, "current", {
          width,
          alignment: "default",
        }),
      ).toBeNull();
    }
    for (const source of [
      '<img src="old.png" onerror="alert(1)">',
      '<img src="old.png" style="position:fixed">',
      '<img src="old.png" src="other.png">',
      '```html\n<img src="old.png" width="300">\n```',
    ]) {
      const htmlState = createSourceEditorState({ text: source });
      expect(
        markdownImageAtPosition(htmlState, source.indexOf("old.png")),
      ).toBeNull();
    }
    expect(
      createMarkdownImageEdit(
        state.update({ changes: { from: 0, insert: "前文" } }).state,
        target,
        "图",
        undefined,
        "current",
        { width: "200", alignment: "default" },
      ),
    ).toBeNull();
  });
  it("updates only the image description and URL, preserving title and surrounding Chinese prose", () => {
    const source = '前文 ![旧描述](assets/旧图.png "原始标题") 后文\n';
    const state = createSourceEditorState({ text: source });
    const target = markdownImageAtPosition(state, source.indexOf("旧描述"));
    expect(target).not.toBeNull();
    expect(target?.source).toBe("assets/旧图.png");
    const transaction = createMarkdownImageEdit(
      state,
      target!,
      "新[描述]",
      "assets/新图.png",
    );
    expect(transaction).not.toBeNull();
    expect(state.update(transaction!).state.sliceDoc()).toBe(
      '前文 ![新\\[描述\\]](assets/新图.png "原始标题") 后文\n',
    );
  });
  it("preserves reference definitions when changing description and replaces only the selected reference when supplying a URL", () => {
    const source = "![原图][image]\n\n[image]: assets/old.png\n";
    const state = createSourceEditorState({ text: source });
    const target = markdownImageAtPosition(state, 3)!;
    expect(
      state
        .update(createMarkdownImageEdit(state, target, "说明")!)
        .state.sliceDoc(),
    ).toBe("![说明][image]\n\n[image]: assets/old.png\n");
    expect(
      state
        .update(
          createMarkdownImageEdit(state, target, "说明", "assets/new.png")!,
        )
        .state.sliceDoc(),
    ).toBe("![说明](<assets/new.png>)\n\n[image]: assets/old.png\n");
  });
  it("resolves full, collapsed and shortcut references with normalized labels and the first definition", () => {
    const source =
      '![一][Shared KEY]\n![shared key][]\n![shared key]\n[普通链接][shared key]\n\n[shared  key]: <assets/中文.png> "标题"\n\n[shared key]: ignored.png\n\n```md\n![代码][shared key]\n```';
    const state = createSourceEditorState({ text: source });
    for (const position of [
      3,
      source.indexOf("![shared key][]") + 3,
      source.indexOf("![shared key]\n") + 3,
    ]) {
      const target = markdownImageAtPosition(state, position)!;
      expect(target.source).toBe("assets/中文.png");
      expect(target.reference).toMatchObject({
        images: 3,
        links: 1,
        label: "shared  key",
        complete: true,
      });
    }
  });
  it("preserves shortcut and collapsed targets when changing the description", () => {
    for (const image of ["![共享]", "![共享][]"]) {
      const source = `${image}\n\n[共享]: assets/old.png`;
      const state = createSourceEditorState({ text: source });
      const target = markdownImageAtPosition(state, 3)!;
      const next = state.update(
        createMarkdownImageEdit(state, target, "新说明")!,
      ).state;
      expect(next.sliceDoc()).toBe("![新说明][共享]\n\n[共享]: assets/old.png");
      expect(markdownImageAtPosition(next, 3)?.source).toBe("assets/old.png");
    }
  });
  it("updates a shared definition locally, retaining the other descriptions, title and line separator", () => {
    const source =
      '[shared]: <assets/old.png> "标题"\r\n\r\n![一][shared]\r\n![二][shared]\r\n[链接][shared]';
    const state = createSourceEditorState({
      text: source,
      lineSeparator: "\r\n",
    });
    const target = markdownImageAtPosition(
      state,
      state.sliceDoc().indexOf("![一]") + 3,
    )!;
    const transaction = createMarkdownImageEdit(
      state,
      target,
      "新说明",
      "assets/new.png",
      "definition",
    )!;
    expect(state.update(transaction).state.sliceDoc()).toBe(
      '[shared]: <assets/new.png> "标题"\r\n\r\n![新说明][shared]\r\n![二][shared]\r\n[链接][shared]',
    );
  });
  it("rejects stale shared definitions and changed affected-reference counts", () => {
    const source = "![一][shared]\n\n[shared]: old.png";
    const state = createSourceEditorState({ text: source });
    const target = markdownImageAtPosition(state, 3)!;
    const changedDefinition = state.update({
      changes: {
        from: state.doc.length - 7,
        to: state.doc.length,
        insert: "new.png",
      },
    }).state;
    expect(
      createMarkdownImageEdit(
        changedDefinition,
        target,
        "一",
        "other.png",
        "definition",
      ),
    ).toBeNull();
    const addedReference = state.update({
      changes: { from: state.doc.length, insert: "\n\n![二][shared]" },
    }).state;
    expect(
      createMarkdownImageEdit(
        addedReference,
        target,
        "一",
        "other.png",
        "definition",
      ),
    ).toBeNull();
  });
  it("rejects stale ranges, unsafe addresses, read-only edits and images inside fenced code", () => {
    const state = createSourceEditorState({ text: "![图](old.png)" });
    const target = markdownImageAtPosition(state, 3)!;
    expect(
      createMarkdownImageEdit(state, target, "图", "javascript:alert(1)"),
    ).toBeNull();
    expect(createMarkdownImageEdit(state, target, "换\n行")).toBeNull();
    expect(
      createMarkdownImageEdit(
        state.update({ changes: { from: 0, insert: "修改" } }).state,
        target,
        "图",
      ),
    ).toBeNull();
    expect(
      createMarkdownImageEdit(
        createSourceEditorState({ text: state.sliceDoc(), readOnly: true }),
        target,
        "图",
      ),
    ).toBeNull();
    expect(
      markdownImageAtPosition(
        createSourceEditorState({ text: "```md\n![图](old.png)\n```" }),
        10,
      ),
    ).toBeNull();
  });
});
