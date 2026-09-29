import { describe, expect, it } from "vitest";
import { renamedDocumentName } from "./rename-document-model.js";

describe("document rename names", () => {
  it.each([
    ["说明.md", "新名称", "新名称.md"],
    ["说明.MARKDOWN", "中文 空格", "中文 空格.MARKDOWN"],
    ["old.md", "v2.说明.md", "v2.说明.md"],
    ["old.md", "README.MD", "README.MD"],
  ])(
    "preserves Markdown extensions for %s → %s",
    (current, input, expected) => {
      expect(renamedDocumentName(current, input)).toBe(expected);
    },
  );
  it.each([
    "",
    "../outside.md",
    "folder/file.md",
    "C:\\other.md",
    "CON.md",
    "con .md",
    "NUL",
    "COM1.md",
    "LPT¹.md",
    "a?.md",
    "a\u0000.md",
    "a\u007f.md",
    "a.md ",
    "a.",
    ".",
    "..",
    "a.txt",
    " name.md",
  ])("rejects invalid filename %j", (input) => {
    expect(() => renamedDocumentName("说明.md", input)).toThrow();
  });
});
