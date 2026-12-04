import { describe, expect, it } from "vitest";
import {
  changeTextSnippets,
  parseTextSnippets,
  textSnippetLimits,
  type TextSnippet,
} from "./text-snippets.js";

const original: TextSnippet = {
  id: "9a4fd837-8a54-4eff-92bb-aceb2bc12ef3",
  name: "周报",
  text: "## 本周\n\n- 进展",
};

describe("Markdown text snippets", () => {
  it("reads the local library, normalizing line endings without trimming Markdown", () => {
    expect(parseTextSnippets(null)).toEqual([]);
    expect(parseTextSnippets("{")).toEqual([]);
    expect(
      parseTextSnippets(
        JSON.stringify([
          null,
          { ...original, name: " 周报 ", text: "    保留  \r\n" },
          original,
        ]),
      ),
    ).toEqual([{ ...original, text: "    保留  \n" }]);
  });

  it("persists a new identifier and keeps it when the snippet is renamed", () => {
    const created = changeTextSnippets([], null, {
      name: "e\u0301",
      text: "# 标题\r\n\r\n",
    });
    expect(created).toMatchObject({
      items: [{ name: "é", text: "# 标题\n\n" }],
      saved: { name: "é", text: "# 标题\n\n" },
    });
    if (typeof created === "string" || created.saved === null)
      throw new Error("expected a saved snippet");
    const renamed = changeTextSnippets(created.items, created.saved, {
      name: "标题",
      text: created.saved.text,
    });
    expect(renamed).toMatchObject({
      saved: { id: created.saved.id, name: "标题" },
    });
  });

  it("rejects case-insensitive duplicate names but permits editing the same snippet", () => {
    const named = { ...original, name: "Project" };
    expect(
      changeTextSnippets([named], null, { name: " project ", text: "Text" }),
    ).toMatch(/同名/u);
    expect(
      changeTextSnippets([named], named, { name: "project", text: "new" }),
    ).toMatchObject({ saved: { name: "project", text: "new" } });
  });

  it("refuses to save or delete a snippet changed in another window", () => {
    const updated = { ...original, text: "已更新" };
    expect(changeTextSnippets([updated], original, null)).toMatch(/其他窗口/u);
    expect(
      changeTextSnippets([], original, { name: "新名称", text: "旧正文" }),
    ).toMatch(/其他窗口/u);
    expect(changeTextSnippets([updated], updated, null)).toEqual({
      items: [],
      saved: null,
    });
  });

  it.each([
    { name: "\n", text: "ok" },
    { name: "名称", text: " \n  \t" },
    { name: "名称", text: "x".repeat(textSnippetLimits.text + 1) },
  ])("rejects invalid drafts", (draft) => {
    expect(typeof changeTextSnippets([], null, draft)).toBe("string");
  });
});
