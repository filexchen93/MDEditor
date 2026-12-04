import { EditorSelection, type Transaction } from "@codemirror/state";
import { undo } from "@codemirror/commands";
import { createMarkdownProfile } from "@mdeditor/markdown";
import { describe, expect, it } from "vitest";

import { createMarkdownFormattingTransaction } from "./formatting.js";
import { createSourceEditorState } from "./source-editor.js";

function format(
  text: string,
  command: Parameters<typeof createMarkdownFormattingTransaction>[1],
  anchor: number,
  head = anchor,
) {
  const initial = createSourceEditorState({ text });
  const selected = initial.update({
    selection: EditorSelection.single(anchor, head),
  }).state;
  return selected.update(createMarkdownFormattingTransaction(selected, command))
    .state;
}

it("labels a new code block while keeping the reversed body selection and toggling off normally", () => {
  const text = "值 = 1";
  const state = createSourceEditorState({
    text,
    defaultCodeLanguage: "python",
  }).update({
    selection: EditorSelection.single(text.length, 0),
  }).state;
  const wrapped = state.update(
    createMarkdownFormattingTransaction(state, "codeBlock"),
  ).state;
  expect(wrapped.sliceDoc()).toBe("```python\n值 = 1\n```");
  expect(wrapped.selection.main).toEqual(
    EditorSelection.range(10 + text.length, 10),
  );
  expect(
    wrapped
      .update(createMarkdownFormattingTransaction(wrapped, "codeBlock"))
      .state.sliceDoc(),
  ).toBe(text);
});

describe("inline formula formatting", () => {
  it("inserts an editable formula in an empty document", () => {
    const result = format("", "inlineMath", 0);
    expect(result.doc.toString()).toBe("$x$");
    expect(result.selection.main).toEqual(EditorSelection.range(1, 2));
  });

  it("keeps surrounding spaces, container markers and selection direction", () => {
    const text = "> - [x]  a^2 + b^2  后文";
    const expression = "a^2 + b^2";
    const from = text.indexOf(expression);
    const result = format(
      text,
      "inlineMath",
      from + expression.length + 2,
      from - 1,
    );
    expect(result.doc.toString()).toBe(
      text.replace(expression, `$${expression}$`),
    );
    expect(result.selection.main).toEqual(
      EditorSelection.range(from + 1 + expression.length, from + 1),
    );
    const again = result.update(
      createMarkdownFormattingTransaction(result, "inlineMath"),
    );
    expect(again.docChanged).toBe(false);
    expect(again.newSelection.eq(result.selection)).toBe(true);
  });

  it("wraps independent ranges and leaves an existing formula unchanged", () => {
    const source = "a^2 和 $b^2$\n\nc^2";
    const initial = createSourceEditorState({ text: source });
    const state = initial.update({
      selection: EditorSelection.create(
        [
          EditorSelection.range(0, 3),
          EditorSelection.cursor(source.indexOf("b^2") + 1),
          EditorSelection.range(source.lastIndexOf("c^2"), source.length),
        ],
        1,
      ),
    }).state;
    const result = state.update(
      createMarkdownFormattingTransaction(state, "inlineMath"),
    ).state;
    expect(result.doc.toString()).toBe("$a^2$ 和 $b^2$\n\n$c^2$");
    expect(
      result.selection.ranges.map((range) =>
        result.sliceDoc(range.from, range.to),
      ),
    ).toEqual(["a^2", "b^2", "c^2"]);
    expect(result.selection.mainIndex).toBe(1);
  });

  it.each([
    ["`code`", "code"],
    ["[text](https://example.test)", "example"],
    ["[text](https://example.test)", "text"],
    ["---\ntitle: 中文\n---\n\n正文", "title"],
    ["| A | B |\n| --- | --- |\n| x | y |", "---"],
    ["$$\na^2\n$$", "a^2"],
    ["a\nb", "a\nb"],
    ["See $a$ and b", "$a$ and b"],
  ])("leaves protected or ambiguous source intact in %s", (text, target) => {
    const from = text.indexOf(target);
    const state = format(text, "inlineMath", from, from + target.length);
    expect(state.doc.toString()).toBe(text);
    expect(state.selection.main).toEqual(
      EditorSelection.range(from, from + target.length),
    );
  });

  it("honors the document profile", () => {
    const state = createSourceEditorState({
      text: "x^2",
      markdownProfile: createMarkdownProfile({ inlineMath: false }),
    });
    expect(
      state.update(createMarkdownFormattingTransaction(state, "inlineMath"))
        .docChanged,
    ).toBe(false);
  });

  it.each(["标题\n---", "> 标题\n> ---", "# 标题 ##  ", "#", "已有 $x$"])(
    "does not turn the closing syntax of %s into prose",
    (text) => {
      expect(format(text, "inlineMath", text.length).doc.toString()).toBe(text);
    },
  );
});

describe("Markdown formatting transactions", () => {
  it("styles block text without consuming headings, list markers, table pipes or code fences", () => {
    const source =
      "# 标题\n\n- 项目\n> 引用\n\n| 列 |\n| --- |\n| 内容 |\n\n```\ncode\n```";
    const state = format(source, "bold", 0, source.length);
    expect(state.doc.toString()).toBe(
      "# **标题**\n\n- **项目**\n> **引用**\n\n| **列** |\n| --- |\n| **内容** |\n\n```\ncode\n```",
    );
    const heading = format("## 中文标题", "bold", 0, 7);
    expect(heading.doc.toString()).toBe("## **中文标题**");
    expect(
      heading.sliceDoc(heading.selection.main.from, heading.selection.main.to),
    ).toBe("中文标题");
    let nested = format("# 标题\n\n- 清单", "bold", 0, 10);
    nested = nested.update(
      createMarkdownFormattingTransaction(nested, "strikethrough"),
    ).state;
    expect(nested.doc.toString()).toBe("# ~~**标题**~~\n\n- ~~**清单**~~");
  });
  it("keeps a caret and partial backwards selections while changing paragraph prefixes", () => {
    const caret = format("中文标题", "heading4", 2);
    expect(caret.doc.toString()).toBe("#### 中文标题");
    expect(caret.selection.main.empty).toBe(true);
    expect(caret.selection.main.head).toBe(7);
    const plain = caret.update(
      createMarkdownFormattingTransaction(caret, "paragraph"),
    ).state;
    expect(plain.doc.toString()).toBe("中文标题");
    expect(plain.selection.main.head).toBe(2);
    const backwards = format("first\nsecond", "bulletList", 9, 2);
    expect(backwards.selection.main.anchor).toBe(13);
    expect(backwards.selection.main.head).toBe(4);
    expect(
      backwards.sliceDoc(
        backwards.selection.main.from,
        backwards.selection.main.to,
      ),
    ).toBe("rst\n- sec");
  });

  it("starts headings, quotes and lists on an empty line with the caret ready to type", () => {
    for (const [command, expected] of [
      ["heading6", "###### "],
      ["blockquote", "> "],
      ["bulletList", "- "],
      ["orderedList", "1. "],
    ] as const) {
      const state = format("", command, 0);
      expect(state.doc.toString()).toBe(expected);
      expect(state.selection.main.empty).toBe(true);
      expect(state.selection.main.head).toBe(expected.length);
    }
  });

  it("turns off future typing at a caret without rewriting existing content", () => {
    const bold = format("**中文内容**", "bold", 4);
    expect(bold.doc.toString()).toBe("**中文内容**");
    expect(bold.selection.main.head).toBe(4);
    const code = format("`some code`", "inlineCode", 4);
    expect(code.doc.toString()).toBe("`some code`");
    expect(code.selection.main.head).toBe(4);
  });
  it("adds and removes nested emphasis without consuming the other style's delimiters", () => {
    let state = format("中文", "bold", 0, 2);
    state = state.update(
      createMarkdownFormattingTransaction(state, "italic"),
    ).state;
    expect(state.doc.toString()).toBe("***中文***");
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("中文");
    state = state.update(
      createMarkdownFormattingTransaction(state, "italic"),
    ).state;
    expect(state.doc.toString()).toBe("**中文**");
    state = state.update(
      createMarkdownFormattingTransaction(state, "bold"),
    ).state;
    expect(state.doc.toString()).toBe("中文");
    expect(format("**中文**", "italic", 0, 6).doc.toString()).toBe(
      "***中文***",
    );
    expect(format("\\*中文\\*", "italic", 2, 4).doc.toString()).toBe(
      "\\**中文*\\*",
    );
  });

  it("wraps and unwraps inline selections while retaining the content selection", () => {
    const bold = format("make this bold", "bold", 5, 9);
    expect(bold.doc.toString()).toBe("make **this** bold");
    expect(
      bold.sliceDoc(bold.selection.main.from, bold.selection.main.to),
    ).toBe("this");

    const unwrapped = bold.update(
      createMarkdownFormattingTransaction(bold, "bold"),
    ).state;
    expect(unwrapped.doc.toString()).toBe("make this bold");
    expect(
      unwrapped.sliceDoc(
        unwrapped.selection.main.from,
        unwrapped.selection.main.to,
      ),
    ).toBe("this");
  });

  it("arms empty text styles and retains direct link insertion placeholders", () => {
    const italic = format("start ", "italic", 6);
    expect(italic.doc.toString()).toBe("start ");
    expect(italic.selection.main.head).toBe(6);
    expect(italic.selection.main.empty).toBe(true);

    const link = format("start ", "link", 6);
    expect(link.doc.toString()).toBe("start [链接文本](https://)");
    expect(
      link.sliceDoc(link.selection.main.from, link.selection.main.to),
    ).toBe("链接文本");
  });

  it("uses a safe inline-code fence when content contains backticks", () => {
    const state = format("a \\`tick\\` x here", "inlineCode", 2, 12);
    expect(state.doc.toString()).toBe("a `` `tick` x `` here");
    expect(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    ).toBe("`tick` x");
    expect(
      state
        .update(createMarkdownFormattingTransaction(state, "inlineCode"))
        .state.doc.toString(),
    ).toBe("a \\`tick\\` x here");
  });

  it("removes an existing link when its label or destination is active", () => {
    const linked = format("MDEditor", "link", 0, 8);
    expect(linked.doc.toString()).toBe("[MDEditor](https://)");
    expect(
      linked
        .update(createMarkdownFormattingTransaction(linked, "link"))
        .state.doc.toString(),
    ).toBe("MDEditor");
  });

  it("inserts and removes images while selecting the next editable field", () => {
    const image = format("架构图", "image", 0, 3);
    expect(image.doc.toString()).toBe("![架构图](图片路径)");
    expect(
      image.sliceDoc(image.selection.main.from, image.selection.main.to),
    ).toBe("图片路径");
    expect(
      image
        .update(createMarkdownFormattingTransaction(image, "image"))
        .state.doc.toString(),
    ).toBe("架构图");

    const placeholder = format("", "image", 0);
    expect(placeholder.doc.toString()).toBe("![图片描述](图片路径)");
    expect(
      placeholder.sliceDoc(
        placeholder.selection.main.from,
        placeholder.selection.main.to,
      ),
    ).toBe("图片描述");
  });

  it("formats multiple Unicode selections in one transaction", () => {
    const initial = createSourceEditorState({ text: "中文 and emoji 🙂" });
    const selected = initial.update({
      selection: EditorSelection.create([
        EditorSelection.range(0, 2),
        EditorSelection.range(13, 15),
      ]),
    }).state;
    const state = selected.update(
      createMarkdownFormattingTransaction(selected, "bold"),
    ).state;

    expect(state.doc.toString()).toBe("**中文** and emoji **🙂**");
    expect(state.selection.ranges).toHaveLength(2);
  });

  it("replaces heading levels and toggles the active heading", () => {
    const heading = format("old\nnext", "heading2", 0, 8);
    expect(heading.doc.toString()).toBe("## old\n## next");

    const changed = heading.update(
      createMarkdownFormattingTransaction(heading, "heading1"),
    ).state;
    expect(changed.doc.toString()).toBe("# old\n# next");

    const plain = changed.update(
      createMarkdownFormattingTransaction(changed, "heading1"),
    ).state;
    expect(plain.doc.toString()).toBe("old\nnext");
  });

  it("formats quotes and either list style as reversible block edits", () => {
    const quoted = format("one\ntwo", "blockquote", 0, 7);
    expect(quoted.doc.toString()).toBe("> one\n> two");
    expect(
      quoted
        .update(createMarkdownFormattingTransaction(quoted, "blockquote"))
        .state.doc.toString(),
    ).toBe("one\ntwo");

    const bullets = format("one\ntwo", "bulletList", 0, 7);
    expect(bullets.doc.toString()).toBe("- one\n- two");
    const numbered = bullets.update(
      createMarkdownFormattingTransaction(bullets, "orderedList"),
    ).state;
    expect(numbered.doc.toString()).toBe("1. one\n2. two");
  });

  it("converts mixed lines to task items and toggles them back to plain text", () => {
    const tasks = format("one\n- [x] done", "taskList", 0, 14);
    expect(tasks.doc.toString()).toBe("- [ ] one\n- [x] done");
    const plain = tasks.update(
      createMarkdownFormattingTransaction(tasks, "taskList"),
    ).state;
    expect(plain.doc.toString()).toBe("one\ndone");

    const empty = format("", "taskList", 0);
    expect(empty.doc.toString()).toBe("- [ ] ");
    expect(empty.selection.main.head).toBe(6);
  });

  it("preserves deep nested-list indentation and recognizes ordered task items", () => {
    const nestedSource = "parent\n    nested\n\tdeep tab";
    const nested = format(nestedSource, "bulletList", 0, nestedSource.length);
    expect(nested.doc.toString()).toBe("- parent\n    - nested\n\t- deep tab");
    expect(
      nested
        .update(createMarkdownFormattingTransaction(nested, "orderedList"))
        .state.doc.toString(),
    ).toBe("1. parent\n    1. nested\n\t1. deep tab");

    const orderedTaskSource = "1. [x] first\n    2. [ ] nested";
    const orderedTasks = format(
      orderedTaskSource,
      "taskList",
      0,
      orderedTaskSource.length,
    );
    expect(orderedTasks.doc.toString()).toBe("first\n    nested");
  });

  it("wraps and unwraps fenced code blocks", () => {
    const fenced = format("const n = 1;", "codeBlock", 0, 12);
    expect(fenced.doc.toString()).toBe("```\nconst n = 1;\n```");
    expect(
      fenced.sliceDoc(fenced.selection.main.from, fenced.selection.main.to),
    ).toBe("const n = 1;");

    const unwrapped = fenced.update(
      createMarkdownFormattingTransaction(fenced, "codeBlock"),
    ).state;
    expect(unwrapped.doc.toString()).toBe("const n = 1;");
  });

  it("wraps and unwraps an isolated KaTeX block", () => {
    const math = format("x^2 + y^2", "mathBlock", 0, 9);
    expect(math.doc.toString()).toBe("```katex\nx^2 + y^2\n```");
    expect(
      math.sliceDoc(math.selection.main.from, math.selection.main.to),
    ).toBe("x^2 + y^2");
    expect(
      math
        .update(createMarkdownFormattingTransaction(math, "mathBlock"))
        .state.doc.toString(),
    ).toBe("x^2 + y^2");
  });

  it.each([
    ["hybrid", "codeBlock"],
    ["hybrid", "mathBlock"],
    ["source", "codeBlock"],
    ["source", "mathBlock"],
  ] as const)(
    "converts prose escapes in %s mode to %s without changing source-mode bytes",
    (mode, command) => {
      const text = "x\\^2 \\+ y\\^2";
      const state = createSourceEditorState({ text, mode }).update({
        selection: EditorSelection.range(text.length, 0),
      }).state;
      const next = state.update(
        createMarkdownFormattingTransaction(state, command),
      ).state;
      const expected = mode === "hybrid" ? "x^2 + y^2" : text;
      expect(next.doc.toString()).toBe(
        "```" +
          (command === "mathBlock" ? "katex" : "") +
          "\n" +
          expected +
          "\n```",
      );
      expect(
        next.sliceDoc(next.selection.main.from, next.selection.main.to),
      ).toBe(expected);
      expect(next.selection.main.anchor).toBeGreaterThan(
        next.selection.main.head,
      );
    },
  );
  it.each(["codeBlock", "mathBlock"] as const)(
    "decodes prose entities before %s",
    (command) => {
      const state = createSourceEditorState({
        text: "a &amp; b",
        mode: "hybrid",
      });
      const next = state.update(
        createMarkdownFormattingTransaction(state, command),
      ).state;
      expect(
        next.sliceDoc(next.selection.main.from, next.selection.main.to),
      ).toBe("a & b");
    },
  );
  it.each(["`a\\*b`", "$\\{x\\}$"])(
    "preserves literal/protected content while fencing %s",
    (text) => {
      const state = createSourceEditorState({ text, mode: "hybrid" });
      const next = state.update(
        createMarkdownFormattingTransaction(state, "codeBlock"),
      ).state;
      expect(
        next.sliceDoc(next.selection.main.from, next.selection.main.to),
      ).toBe(text);
    },
  );
  it("keeps CRLF and restores escaped prose when undoing a math conversion", () => {
    const text = "x\\^2 \\+ y\\^2";
    let state = createSourceEditorState({
      text,
      mode: "hybrid",
      lineSeparator: "\r\n",
    });
    state = state.update(
      createMarkdownFormattingTransaction(state, "mathBlock"),
    ).state;
    expect(state.sliceDoc()).toBe("```katex\r\nx^2 + y^2\r\n```");
    expect(
      undo({
        state,
        dispatch(transaction: Transaction) {
          state = transaction.state;
        },
      }),
    ).toBe(true);
    expect(state.sliceDoc()).toBe(text);
  });
  it("chooses a safe block fence after decoding literal backticks", () => {
    const state = createSourceEditorState({
      text: "\\`\\`\\`",
      mode: "hybrid",
    });
    const next = state.update(
      createMarkdownFormattingTransaction(state, "codeBlock"),
    ).state;
    expect(next.doc.toString()).toBe("````\n```\n````");
  });

  it("inserts tables, rules, a TOC and page breaks without deleting selected text", () => {
    const rule = format("before\nafter", "horizontalRule", 0, 6);
    expect(rule.doc.toString()).toBe("before\n\n---\n\nafter");

    const pageBreak = format("before\nafter", "pageBreak", 0, 6);
    expect(pageBreak.doc.toString()).toBe(
      'before\n\n<div class="page-break"></div>\n\nafter',
    );

    const toc = format("before\nafter", "toc", 0, 6);
    expect(toc.doc.toString()).toBe("before\n\n[toc]\n\nafter");
    expect(toc.selection.main.head).toBe("before\n\n[toc]".length);

    const table = format("保留", "table", 0, 2);
    expect(table.doc.toString()).toBe(
      "保留\n\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |",
    );
    expect(
      table.sliceDoc(table.selection.main.from, table.selection.main.to),
    ).toBe("");
    expect(table.selection.main.head).toBe(
      table.doc.toString().indexOf("|  |") + 2,
    );
  });

  it("serializes inserted block newlines with the document line ending", () => {
    const initial = createSourceEditorState({
      text: "one\r\ntwo",
      lineSeparator: "\r\n",
    });
    const selected = initial.update({
      selection: { anchor: 0, head: 7 },
    }).state;
    const state = selected.update(
      createMarkdownFormattingTransaction(selected, "bulletList"),
    ).state;

    expect(state.sliceDoc()).toBe("- one\r\n- two");

    const toc = state.update({ selection: { anchor: state.doc.length } }).state;
    expect(
      toc
        .update(createMarkdownFormattingTransaction(toc, "toc"))
        .state.sliceDoc(),
    ).toBe("- one\r\n- two\r\n\r\n[toc]");
  });
});
