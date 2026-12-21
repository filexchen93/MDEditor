import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { highlightTree, tags } from "@lezer/highlight";
import {
  codeHighlightLimits,
  codeLanguageChoices,
  codeLanguageForInfo,
  codeLanguageId,
  codeTokenHighlighter,
  highlightCode,
} from "./index.js";

const samples = [
  ["javascript", 'const 消息 = "你好🙂"; // 保留\nconsole.log(消息);'],
  ["typescript", 'const 消息: string = "你好🙂"; // 保留\nconsole.log(消息);'],
  ["json", '{"消息": "你好🙂", "启用": true, "次数": 42}'],
  ["jsonc", '{"消息": "你好🙂", // 注释\n "启用": true}'],
  ["html", '<div title="你好🙂">中文 &amp; 标签</div><!-- 保留 -->'],
  ["xml", '<note id="1"><!-- 保留 --><body>你好🙂</body></note>'],
  ["css", '.示例 { color: red; content: "你好🙂"; } /* 保留 */'],
  ["python", 'def 问候(名字):\n    # 保留\n    return "你好🙂" + 名字'],
  ["bash", '# 保留\nif true; then\n  echo "你好🙂"\nfi'],
  ["powershell", '# 保留\n$msg = "你好🙂"\nif ($true) { Write-Host $msg }'],
  ["sql", "-- 保留\nSELECT 名字 FROM 成员 WHERE 状态 = '你好🙂';"],
  ["yaml", '消息: "你好🙂"\n启用: true # 保留'],
  ["toml", '# 保留\n[section]\nname = "你好🙂"\ncount = 42'],
  ["ini", "# 保留\n[server]\nhost = localhost\nport = 8080"],
  [
    "rust",
    'fn main() {\n    let 消息 = "你好🙂"; // 保留\n    println!("{}", 消息);\n}',
  ],
  [
    "go",
    'package main\n// 保留\nfunc main() {\n\tmsg := "你好🙂"\n\tprintln(msg)\n}',
  ],
  ["c", "#include <stdio.h>\nint main(void) {\n  // 保留\n  return 0;\n}"],
  [
    "cpp",
    '#include <string>\n// 保留\nstd::string msg = "你好🙂";\nint main() { return 0; }',
  ],
  [
    "java",
    'public class App {\n  // 保留\n  public static void main(String[] args) {\n    String s = "你好🙂";\n  }\n}',
  ],
  [
    "csharp",
    'public class App {\n  // 保留\n  public static void Main() { var s = "你好🙂"; }\n}',
  ],
  [
    "kotlin",
    'fun main() {\n  // 保留\n  val msg: String = "你好🙂"\n  println(msg)\n}',
  ],
  ["swift", 'let msg = "你好🙂" // 保留\nif true { print(msg) }'],
  ["ruby", '# 保留\ndef greet(name)\n  "你好🙂 #{name}"\nend'],
  ["lua", '-- 保留\nlocal function greet()\n  return "你好🙂"\nend'],
  ["dockerfile", '# 保留\nFROM node:22-alpine\nENV MSG="你好🙂"\nRUN echo ok'],
  ["diff", "@@ -1,2 +1,2 @@\n-旧内容\n+新内容🙂"],
  ["markdown", "# 中文标题\n\n**正文**与[链接](https://example.com/)\n"],
] as const;

describe("shared code grammar highlighting", () => {
  beforeEach(() => {
    vi.spyOn(performance, "now").mockReturnValue(0);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it.each(samples)(
    "%s produces ordered ranges while retaining every source character",
    (language, source) => {
      const spans = highlightCode(source, `${language} title="附加信息"`);
      expect(spans).not.toBeNull();
      expect(spans!.length).toBeGreaterThan(0);
      let cursor = 0;
      const segments: string[] = [];
      for (const span of spans!) {
        expect(span.from).toBeGreaterThanOrEqual(cursor);
        expect(span.to).toBeGreaterThan(span.from);
        expect(span.to).toBeLessThanOrEqual(source.length);
        expect(span.className).toMatch(
          /^cm-code-(?:keyword|string|literal|comment|definition|function)(?: cm-code-(?:keyword|string|literal|comment|definition|function))*$/u,
        );
        segments.push(
          source.slice(cursor, span.from),
          source.slice(span.from, span.to),
        );
        cursor = span.to;
      }
      segments.push(source.slice(cursor));
      expect(segments.join("")).toBe(source);
    },
  );

  it.each([
    ["JS title=中文", "javascript"],
    ["  TsX meta", "typescript"],
    ["JSONC", "jsonc"],
    ["HtM", "html"],
    ["PY", "python"],
    ["Sh", "bash"],
    ["shell", "bash"],
    ["zsh", "bash"],
    ["YML", "yaml"],
    ["RS", "rust"],
    ["MD", "markdown"],
    ["svg", "xml"],
    ["pwsh", "powershell"],
    ["ps1", "powershell"],
    ["golang", "go"],
    ["c++", "cpp"],
    ["hpp", "cpp"],
    ["cs", "csharp"],
    ["c#", "csharp"],
    ["kt", "kotlin"],
    ["rb", "ruby"],
    ["docker", "dockerfile"],
    ["patch", "diff"],
    ["properties", "ini"],
    ["conf", "ini"],
  ])("%s resolves only the first info word to %s", (info, expected) => {
    expect(codeLanguageId(info)).toBe(expected);
    expect(codeLanguageForInfo(info)).toBe(codeLanguageForInfo(expected));
  });

  it.each([
    undefined,
    "",
    "custom-python",
    "pythonish",
    "<script>alert(1)</script>",
    'unknown" onclick="x',
    "mermaid",
    "math",
    "katex",
  ])("unknown or reserved info %s leaves code as text", (info) => {
    expect(codeLanguageId(info)).toBeNull();
    expect(highlightCode('<img src=x onerror="x">中文🙂', info)).toBeNull();
  });

  it.each(["text", "txt", "plain", "plaintext"])(
    "%s explicitly stays plain",
    (info) => {
      expect(codeLanguageId(info)).toBe("text");
      expect(codeLanguageForInfo(info)).toBeNull();
      expect(highlightCode("const 中文 = 1;", info)).toBeNull();
    },
  );

  it("uses UTF-16 positions across CRLF, a BOM, Unicode and literal HTML inside strings", () => {
    const source = '\ufeffconst 中文 = "<script>🙂</script>";\r\n// 尾行\r\n';
    const spans = highlightCode(source, "js")!;
    expect(
      spans.find(
        (span) => source.slice(span.from, span.to) === '"<script>🙂</script>"',
      )?.className,
    ).toBe("cm-code-string");
    expect(
      spans.find((span) => source.slice(span.from, span.to) === "// 尾行\r")
        ?.className,
    ).toBe("cm-code-comment");
  });

  it("keeps the exact block limit available and falls back beyond it", () => {
    const source =
      " ".repeat(codeHighlightLimits.charactersPerBlock - 4) + "true";
    expect(highlightCode(source, "js")?.at(-1)).toMatchObject({
      from: source.length - 4,
      to: source.length,
      className: "cm-code-literal",
    });
    expect(highlightCode(" " + source, "js")).toBeNull();
  });

  it("bounds the number of output spans with an intact text fallback", () => {
    expect(
      highlightCode(
        "1 ".repeat(codeHighlightLimits.spansPerBlock + 1),
        "javascript",
      ),
    ).toBeNull();
  });

  it("provides one immutable choice per canonical language", () => {
    expect(codeLanguageChoices).toHaveLength(28);
    expect(new Set(codeLanguageChoices.map((choice) => choice.id)).size).toBe(
      28,
    );
    expect(Object.isFrozen(codeLanguageChoices)).toBe(true);
    for (const choice of codeLanguageChoices) {
      expect(Object.isFrozen(choice)).toBe(true);
      expect(codeLanguageId(choice.id)).toBe(choice.id);
      expect(choice.label).not.toBe("");
    }
  });

  it("leaves code as text when the document has no highlighting time left", () => {
    expect(highlightCode("const 中文 = 1;", "js", 0)).toBeNull();
  });

  it("abandons incomplete presentation after the parser budget expires", () => {
    vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValue(51);
    expect(highlightCode("1 ".repeat(9000), "javascript")).toBeNull();
  });

  it("separates code Markdown from the outer document's editing language", () => {
    expect(codeLanguageForInfo("markdown")!.data).not.toBe(
      markdownLanguage.data,
    );
  });

  it("keeps ordinary document heading tags out of code-token styling", () => {
    expect(codeTokenHighlighter.style([tags.heading])).toBeNull();
    expect(
      highlightCode("# 代码中的标题", "markdown")?.some(
        (span) => span.className === "cm-code-definition",
      ),
    ).toBe(true);
  });

  it("scopes code-token highlighting away from outer Markdown syntax marks", () => {
    const outer = markdown({
      base: markdownLanguage,
      codeLanguages: codeLanguageForInfo,
    });
    const doc = [
      "# 文档标题",
      "",
      '[**说明资料**](old.md "标题")',
      "",
      "```diff",
      "@@ -1,1 +1,1 @@",
      "-旧内容",
      "+新内容",
      "```",
      "",
      "```markdown",
      "# 代码中的标题",
      "```",
    ].join("\n");
    const tree = outer.language.parser.parse(doc);
    const fenceStart = doc.indexOf("```diff");
    const spans: { from: number; to: number; className: string }[] = [];
    highlightTree(tree, codeTokenHighlighter, (from, to, className) => {
      spans.push({ from, to, className });
    });
    expect(spans.filter((span) => span.from < fenceStart)).toEqual([]);
    expect(
      spans.some(
        (span) =>
          span.className === "cm-code-definition" &&
          doc.slice(span.from, span.to) === "@@ -1,1 +1,1 @@",
      ),
    ).toBe(true);
    expect(
      spans.some(
        (span) =>
          span.className === "cm-code-definition" &&
          doc.slice(span.from, span.to) === "# 代码中的标题",
      ),
    ).toBe(true);
  });
});
