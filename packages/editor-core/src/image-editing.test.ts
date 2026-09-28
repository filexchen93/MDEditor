import { describe, expect, it } from "vitest";
import { createSourceEditorState } from "./source-editor.js";
import {
  createMarkdownImageEdit,
  markdownImageAtPosition,
} from "./image-editing.js";

describe("local image editing", () => {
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
