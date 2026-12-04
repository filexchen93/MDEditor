import { describe, expect, it } from "vitest";
import {
  createDocumentInformationEdits,
  readDocumentInformation,
  type DocumentInformationPatch,
} from "./document-information.js";
import { createMarkdownProfile } from "./profile.js";

function update(source: string, patch: DocumentInformationPatch) {
  const result = createDocumentInformationEdits(source, patch);
  expect(result.error).toBeNull();
  let output = "",
    at = 0;
  for (const change of result.changes) {
    expect(change.from).toBeGreaterThanOrEqual(at);
    output += source.slice(at, change.from) + change.insert;
    at = change.to;
  }
  return output + source.slice(at);
}
const body =
  "# 正文😀\n\n**原文** [链接](one.md)\n\n```yaml\ntitle: 字面值\n```\n";

describe("authored document information", () => {
  it.each([
    "text",
    "---\nbody without closing",
    "```yaml\ntitle: literal\n```",
    "\n---\ntitle: body\n---",
  ])("does not reinterpret ordinary Markdown: %s", (source) => {
    expect(readDocumentInformation(source).status).toBe("absent");
  });
  it("reads common fields and tags without interpreting document commands", () => {
    const source =
      "---\ntitle: '项目: 周报'\nsubtitle: 阶段二\nauthor: [林川, 苏禾]\ndate: 2026-10-19\nsubject: 进展\ndescription: |-\n  第一行\n  第二行\ntags: [项目, 进展]\nmdeditor-cover: true\nappend-body: '<script>bad()</script>'\n---\n" +
      body;
    expect(readDocumentInformation(source).information).toEqual({
      title: "项目: 周报",
      subtitle: "阶段二",
      authors: ["林川", "苏禾"],
      date: "2026-10-19",
      subject: "进展",
      description: "第一行\n第二行",
      keywords: ["项目", "进展"],
      cover: true,
    });
  });
  it("uses explicit keywords before tags", () => {
    expect(
      readDocumentInformation("---\nkeywords: [优先]\ntags: [其他]\n---")
        .information.keywords,
    ).toEqual(["优先"]);
  });
  it("preserves scalar spelling and comments on unchanged apply", () => {
    const source =
      "---\n# title note\n'title': '原名' # 行尾\nauthor: [林川, 苏禾]\ncustom: &base\n  nested: yes\ncopy: *base\n...\n" +
      body;
    expect(update(source, { title: "原名", authors: ["林川", "苏禾"] })).toBe(
      source,
    );
    expect(createDocumentInformationEdits(source, {}).changes).toEqual([]);
  });
  it("edits one scalar without serializing any other source", () => {
    const source =
      "---\n# title note\n'title': '原名' # 行尾\ncustom:\n  nested: yes # 保留\n...\n" +
      body;
    expect(update(source, { title: '新名: "测试" 😀' })).toBe(
      source.replace("'原名'", JSON.stringify('新名: "测试" 😀')),
    );
  });
  it("adds only changed known fields and retains the closing marker", () => {
    const source = "---\ncustom: |\n  原有: 文字\n# final note\n...\n" + body;
    const updated = update(source, {
      title: "新标题",
      authors: ["林川", "苏禾"],
      cover: true,
    });
    expect(updated).toBe(
      source.replace(
        "...\n",
        'title: "新标题"\nauthor: ["林川","苏禾"]\nmdeditor-cover: true\n...\n',
      ),
    );
  });
  it.each(["title:\n", "title: # 保留\n", "title: null\n", "title: ~\n"])(
    "fills an empty scalar: %s",
    (field) => {
      const source = `---\n${field}custom: yes\n---\n${body}`;
      const updated = update(source, { title: "新标题" });
      expect(readDocumentInformation(updated).information.title).toBe("新标题");
      expect(updated).toContain("custom: yes\n---\n" + body);
      if (field.includes("#")) expect(updated).toContain("# 保留");
    },
  );
  it.each(["|-", ">+", "|2-"])(
    "replaces a block scalar and retains its header comment: %s",
    (marker) => {
      const source = `---\ntitle: ${marker} # 标题备注\n  原标题\n  第二行\ncustom: unchanged\n---\n${body}`;
      const updated = update(source, { title: "新标题" });
      expect(updated).toContain(
        'title: "新标题" # 标题备注\ncustom: unchanged',
      );
      expect(updated.endsWith(body)).toBe(true);
    },
  );
  it.each(["{}", "{title: Old}", "{title: Old, # note\n}", "{title:}"])(
    "adds fields to a flow root: %s",
    (mapping) => {
      const updated = update(`---\n${mapping}\n---\n${body}`, {
        title: "New",
        date: "2026-10-19",
      });
      expect(readDocumentInformation(updated).information).toMatchObject({
        title: "New",
        date: "2026-10-19",
      });
      expect(updated.endsWith(body)).toBe(true);
      if (mapping.includes("#")) expect(updated).toContain("# note");
    },
  );
  it("keeps CRLF, BOM, all other fields and the body's final newline", () => {
    const source =
      "\uFEFF---\r\ntitle: Old # keep\r\ncustom: yes\r\n...\r\n正文😀";
    const updated = update(source, { title: "新标题", date: "2026-10-19" });
    expect(updated.startsWith("\uFEFF---\r\n")).toBe(true);
    expect(updated).toContain(
      'title: "新标题" # keep\r\ncustom: yes\r\ndate: "2026-10-19"\r\n...\r\n正文😀',
    );
    expect(updated.replaceAll("\r\n", "")).not.toContain("\n");
  });
  it.each(["", body, "\uFEFF正文\r\n", "\n正文\n"])(
    "inserts before an untouched body: %s",
    (source) => {
      const updated = update(source, { title: "新标题" });
      const at = source.startsWith("\uFEFF") ? 1 : 0;
      expect(updated.endsWith(source.slice(at))).toBe(true);
      expect(readDocumentInformation(updated).information.title).toBe("新标题");
      if (!source) expect(updated.endsWith("---")).toBe(true);
    },
  );
  it("does not treat Unicode separators inside a scalar as YAML delimiters", () => {
    const title = "第一段\u2028---\u2029末尾";
    const source = `---\ntitle: ${JSON.stringify(title)}\n---\n${body}`;
    expect(readDocumentInformation(source).information.title).toBe(title);
    expect(
      readDocumentInformation(update(source, { subtitle: "副标题" }))
        .information.title,
    ).toBe(title);
  });
  it("does not create an empty header", () => {
    expect(update(body, { title: "", authors: [], cover: false })).toBe(body);
  });
  it.each(["---\n---", "---\n# only a note\n...", "---\n\n---"])(
    "supports an empty header: %s",
    (source) => {
      expect(readDocumentInformation(source).status).toBe("ready");
      expect(
        readDocumentInformation(update(source, { title: "标题" })).information
          .title,
      ).toBe("标题");
    },
  );
  it.each(["title: [broken", "title: A\ntitle: B", "- sequence-root"])(
    "keeps invalid metadata recoverable: %s",
    (content) => {
      const source = `---\n${content}\n---\n${body}`;
      expect(readDocumentInformation(source).status).toBe("invalid");
      const result = createDocumentInformationEdits(source, { title: "New" });
      expect(result.changes).toEqual([]);
      expect(result.error).toBeTypeOf("string");
    },
  );
  it("never expands aliases or coerces complex known fields", () => {
    const source =
      "---\nbase: &base [A, B]\ntitle: *base\nauthor: [{name: 林川}]\nmdeditor-cover: 'true'\ncustom: !unknown payload\n---\n" +
      body;
    const read = readDocumentInformation(source);
    expect(read.status).toBe("ready");
    expect(read.unsupported).toEqual(["title", "authors", "cover"]);
    expect(read.information.cover).toBe(false);
    expect(
      createDocumentInformationEdits(source, { title: "New" }).error,
    ).toContain("复杂 YAML");
    expect(update(source, { date: "2026-10-19" })).toContain(
      "title: *base\nauthor: [{name: 林川}]",
    );
  });
  it("bounds header parsing and rejects control characters", () => {
    expect(
      readDocumentInformation("---\n#" + "x".repeat(65536) + "\n---").status,
    ).toBe("invalid");
    expect(
      createDocumentInformationEdits(body, { title: "bad\u0000value" }).error,
    ).not.toBeNull();
    expect(
      createDocumentInformationEdits(body, { title: "x".repeat(513) }).error,
    ).not.toBeNull();
  });
  it("respects a disabled front-matter profile", () => {
    const profile = createMarkdownProfile({ frontMatter: false });
    expect(readDocumentInformation("---\ntitle: A\n---", profile).status).toBe(
      "disabled",
    );
    expect(
      createDocumentInformationEdits(body, { title: "New" }, profile).changes,
    ).toEqual([]);
  });
  it.each(["\ud800", "\udfff", "\ufffe", "\uffff", "\u0001"])(
    "rejects non-XML plain text characters while accepting astral Unicode: %s",
    (character) => {
      expect(
        createDocumentInformationEdits(body, { title: `坏${character}` }).error,
      ).not.toBeNull();
      expect(
        createDocumentInformationEdits(body, { title: "中文😀" }).error,
      ).toBeNull();
    },
  );
  it("edits a small header without returning a full-body replacement", () => {
    const source = "---\ntitle: Old\n---\n" + "body 😀\n".repeat(100000);
    const edits = createDocumentInformationEdits(source, { title: "New" });
    expect(edits.changes).toEqual([{ from: 11, to: 14, insert: '"New"' }]);
  });
});
