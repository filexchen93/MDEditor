import { describe, expect, it } from "vitest";

import type { WorkspaceEntry } from "@mdeditor/document-session";

import {
  deriveVirtualRange,
  filterWorkspaceEntries,
  deriveWorkspaceTree,
  findWorkspaceDocumentEntry,
  findWorkspaceLinkDocument,
  relativeWorkspaceDocumentLink,
  workspaceRelativeDocumentPath,
  workspaceImageReferenceMatches,
} from "./workspace-files-model.js";

const entries: readonly WorkspaceEntry[] = [
  { relativePath: "docs", name: "docs", kind: "directory", bytes: null },
  {
    relativePath: "docs/中文 指南.md",
    name: "中文 指南.md",
    kind: "file",
    bytes: 12,
  },
  {
    relativePath: "images/cover.png",
    name: "cover.png",
    kind: "file",
    bytes: 20,
  },
];

describe("workspace file list", () => {
  it("recognizes only indexed workspace Markdown files from an existing link address", () => {
    const workspace = { root: "C:\\notes", name: "notes", entries };
    const source = "docs/deep/Start.md";
    expect(
      findWorkspaceLinkDocument(
        workspace,
        source,
        "../%E4%B8%AD%E6%96%87%20%E6%8C%87%E5%8D%97.MD#旧标题",
      ),
    ).toBe(entries[1]);
    expect(
      findWorkspaceLinkDocument(workspace, source, "./../中文 指南.md"),
    ).toBe(entries[1]);
    for (const invalid of [
      "#标题",
      "/docs/中文 指南.md",
      "../../../docs/中文 指南.md",
      "../../docs%2F中文 指南.md",
      "../%ZZ.md",
      "../中文 指南.md?view",
      "../../images/cover.png",
      "https://example.com/中文.md",
    ])
      expect(
        findWorkspaceLinkDocument(workspace, source, invalid),
      ).toBeUndefined();
  });
  it("generates relative links without mixing filename punctuation with Markdown or URL syntax", () => {
    expect(
      relativeWorkspaceDocumentLink("docs/开始.md", "docs/Chapter.md"),
    ).toBe("Chapter.md");
    expect(
      relativeWorkspaceDocumentLink(
        "docs/nested/Start.md",
        "目录/Guide #1(100%).md",
      ),
    ).toBe("../../%E7%9B%AE%E5%BD%95/Guide%20%231%28100%25%29.md");
    expect(relativeWorkspaceDocumentLink("Start.md", "notes/a:b&c.md")).toBe(
      "notes/a%3Ab%26c.md",
    );
  });
  it("locates only indexed files, preferring an exact path and refusing ambiguous casing", () => {
    const upper: WorkspaceEntry = {
      name: "Guide.md",
      relativePath: "docs/Guide.md",
      kind: "file",
      bytes: 1,
    };
    const lower = { ...upper, name: "guide.md", relativePath: "docs/guide.md" };
    const windows = {
      name: "notes",
      root: "C:\\notes",
      entries: [upper, lower, ...entries],
    };
    expect(
      findWorkspaceDocumentEntry(windows, "c:\\NOTES\\docs\\guide.md"),
    ).toBe(lower);
    expect(
      findWorkspaceDocumentEntry(windows, "c:\\NOTES\\DOCS\\GUIDE.MD"),
    ).toBeUndefined();
    expect(
      findWorkspaceDocumentEntry(
        { ...windows, entries: [upper] },
        "c:/NOTES/DOCS/GUIDE.MD",
      ),
    ).toBe(upper);
    expect(
      findWorkspaceDocumentEntry(
        { ...windows, root: "/notes" },
        "/notes/docs/GUIDE.MD",
      ),
    ).toBeUndefined();
    expect(
      findWorkspaceDocumentEntry(windows, "C:/notes/docs"),
    ).toBeUndefined();
    expect(
      findWorkspaceDocumentEntry(windows, "C:/notes-other/docs/Guide.md"),
    ).toBeUndefined();
  });
  it("matches local image references with encoded Unicode, dot segments and Windows case", () => {
    expect(
      workspaceImageReferenceMatches(
        "docs/deep/note.md",
        "图片/封面 图.png",
        "../../%E5%9B%BE%E7%89%87/%E5%B0%81%E9%9D%A2%20%E5%9B%BE.png",
        false,
      ),
    ).toBe(true);
    expect(
      workspaceImageReferenceMatches(
        "docs/note.md",
        "assets/photo.png",
        "../ASSETS/./PHOTO.png#view",
        true,
      ),
    ).toBe(true);
    expect(
      workspaceImageReferenceMatches(
        "docs/note.md",
        "assets/photo.png",
        "../ASSETS/PHOTO.png",
        false,
      ),
    ).toBe(false);
  });
  it("never treats remote, absolute, malformed or escaping image sources as relative references", () => {
    for (const target of [
      "https://example.com/photo.png",
      "data:image/png;base64,AA==",
      "file:///assets/photo.png",
      "C:\\assets\\photo.png",
      "/assets/photo.png",
      "../../assets/photo.png",
      "%invalid",
    ]) {
      expect(
        workspaceImageReferenceMatches(
          "docs/note.md",
          "assets/photo.png",
          target,
          true,
        ),
      ).toBe(false);
    }
  });
  it("filters normalized relative paths without changing the source order", () => {
    expect(filterWorkspaceEntries(entries, " 中文 ")).toEqual([entries[1]]);
    expect(filterWorkspaceEntries(entries, "IMAGES/")).toEqual([entries[2]]);
    expect(filterWorkspaceEntries(entries, "  ")).toBe(entries);
  });

  it("derives bounded overscanned ranges for a large virtual list", () => {
    expect(deriveVirtualRange(20_000, 15_000, 600)).toEqual({
      start: 492,
      end: 528,
    });
    expect(deriveVirtualRange(4, -20, 0)).toEqual({ start: 0, end: 4 });
    expect(deriveVirtualRange(0, 100, 300)).toEqual({ start: 0, end: 0 });
  });
  it("keeps hierarchy and sibling metadata when sorting, collapsing and filtering", () => {
    const values: readonly WorkspaceEntry[] = [
      { relativePath: "docs/10.md", name: "10.md", kind: "file", bytes: 10 },
      { relativePath: "docs/2.md", name: "2.md", kind: "file", bytes: 200 },
      {
        relativePath: "docs/picture.png",
        name: "picture.png",
        kind: "file",
        bytes: 300,
      },
      { relativePath: "docs", name: "docs", kind: "directory", bytes: null },
      { relativePath: "开始.md", name: "开始.md", kind: "file", bytes: 3 },
    ];
    const tree = deriveWorkspaceTree(values, "", "all", "name", new Set());
    expect(tree.map(({ entry }) => entry.relativePath)).toEqual([
      "docs",
      "docs/2.md",
      "docs/10.md",
      "docs/picture.png",
      "开始.md",
    ]);
    expect(tree[1]).toMatchObject({ level: 2, position: 1, siblings: 3 });
    expect(tree[4]).toMatchObject({ level: 1, position: 2, siblings: 2 });
    expect(
      deriveWorkspaceTree(values, "", "all", "name", new Set(["docs"])).map(
        ({ entry }) => entry.relativePath,
      ),
    ).toEqual(["docs", "开始.md"]);
    expect(
      deriveWorkspaceTree(
        values,
        "2.md",
        "markdown",
        "name",
        new Set(["docs"]),
      ).map(({ entry }) => entry.relativePath),
    ).toEqual(["docs", "docs/2.md"]);
    expect(
      deriveWorkspaceTree(values, "", "image", "name", new Set()).map(
        ({ entry }) => entry.relativePath,
      ),
    ).toEqual(["docs", "docs/picture.png"]);
    expect(
      deriveWorkspaceTree(values, "", "markdown", "name-desc", new Set()).map(
        ({ entry }) => entry.relativePath,
      ),
    ).toEqual(["docs", "docs/10.md", "docs/2.md", "开始.md"]);
    expect(
      deriveWorkspaceTree(values, "", "all", "size", new Set())
        .slice(1, 4)
        .map(({ entry }) => entry.bytes),
    ).toEqual([300, 200, 10]);
  });
  it("locates only documents within the selected root including Windows case and UNC paths", () => {
    expect(
      workspaceRelativeDocumentPath("C:\\项目", "c:\\项目\\资料\\开始.md"),
    ).toBe("资料/开始.md");
    expect(
      workspaceRelativeDocumentPath(
        "\\\\server\\share",
        "\\\\SERVER\\share\\图.md",
      ),
    ).toBe("图.md");
    expect(
      workspaceRelativeDocumentPath("C:\\项目", "C:\\项目副本\\图.md"),
    ).toBeNull();
    expect(
      workspaceRelativeDocumentPath("/home/Docs", "/home/docs/a.md"),
    ).toBeNull();
    expect(workspaceRelativeDocumentPath("C:\\项目", null)).toBeNull();
  });
});
