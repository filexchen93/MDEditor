import { describe, expect, it } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { createSourceEditorState } from "./source-editor.js";
import { prepareCodeIndentation } from "./code-indent.js";

function indent(text: string, from = text.indexOf("\n") + 1, to = from) {
  const state = createSourceEditorState({ text }).update({
    selection: { anchor: from, head: to },
  }).state;
  const plan = prepareCodeIndentation(state);
  return plan.status === "ready"
    ? state.update({ changes: plan.changes }).newDoc.toString()
    : plan.status;
}

describe("code block auto indentation", () => {
  it("indents JavaScript around multiline string and comment contents", () => {
    const text = [
      "~~~js",
      "function f() {",
      "const value = `start",
      "  literal",
      " finish`;",
      "const quoted = 'start\\",
      "   literal';",
      "/* first",
      "  preserve me",
      " */",
      "if (value) {",
      "return quoted;",
      "}",
      "}",
      "~~~",
    ].join("\n");
    const expected = [
      "~~~js",
      "function f() {",
      "  const value = `start",
      "  literal",
      " finish`;",
      "  const quoted = 'start\\",
      "   literal';",
      "  /* first",
      "  preserve me",
      " */",
      "  if (value) {",
      "    return quoted;",
      "  }",
      "}",
      "~~~",
    ].join("\n");
    expect(indent(text)).toBe(expected);
    expect(indent(expected)).toBe("unchanged");
  });

  it("preserves quote and list prefixes and the fence's optional indentation", () => {
    const text =
      '> - item\n>\n>     ~~~~json meta\n>     {\n>     "item": {\n>     "name": "中文"\n>     }\n>     }\n>     ~~~~\n\n尾段';
    const expected =
      '> - item\n>\n>     ~~~~json meta\n>     {\n>       "item": {\n>         "name": "中文"\n>       }\n>     }\n>     ~~~~\n\n尾段';
    expect(indent(text, text.indexOf('"name"'))).toBe(expected);
  });

  it("uses the complete language tree for late lines and preserves literal whitespace", () => {
    const text =
      "~~~js\nfunction run() {\n" +
      "  value();\n".repeat(520) +
      "const message = `first\n    literal\nend`;\nfinal();\n}\n~~~";
    const state = createSourceEditorState({ text }).update({
      selection: {
        anchor: text.indexOf("const message"),
        head: text.lastIndexOf("\n}"),
      },
    }).state;
    expect(ensureSyntaxTree(state, state.doc.length, 500)).not.toBeNull();
    const plan = prepareCodeIndentation(state);
    expect(plan.status).toBe("ready");
    if (plan.status !== "ready")
      throw new Error("Expected an indentation plan");
    expect(state.update({ changes: plan.changes }).newDoc.toString()).toBe(
      text
        .replace("\nconst message", "\n  const message")
        .replace("\nfinal();", "\n  final();"),
    );
  });

  it("edits only selected lines and excludes the next line at the selection end", () => {
    const text = "~~~js\nfunction f() {\nfirst();\nsecond();\n}\n~~~";
    const start = text.indexOf("first");
    const end = text.indexOf("second");
    expect(indent(text, start, end)).toBe(
      text.replace("first();", "  first();"),
    );
    expect(indent(text, end, start)).toBe(
      text.replace("first();", "  first();"),
    );
  });

  it("limits the shortcut to selections inside one code body", () => {
    const text = "~~~js\nfunction f() {\nfirst();\n}\n~~~\n\n尾段";
    const state = createSourceEditorState({ text });
    const first = text.indexOf("first");
    const closing = text.lastIndexOf("~~~");
    const plan = (anchor: number, head: number) =>
      prepareCodeIndentation(
        state.update({ selection: { anchor, head } }).state,
        undefined,
        "selected-code",
      ).status;
    expect(plan(closing, first)).toBe("ready");
    expect(plan(first, first)).toBe("selection");
    expect(plan(0, first + 1)).toBe("selection");
    expect(plan(first, closing + 1)).toBe("selection");
  });

  it("maintains Python nesting when normalizing spaces", () => {
    const text =
      "~~~py\nif flag:\n  if y:\n    print('y')\n  print('x')\nprint('outside')\n~~~";
    expect(indent(text)).toBe(
      "~~~py\nif flag:\n    if y:\n        print('y')\n    print('x')\nprint('outside')\n~~~",
    );
  });

  it.each([
    [
      "ts",
      "function wrap<T>(value: T) {\nreturn { value };\n}",
      "function wrap<T>(value: T) {\n  return { value };\n}",
    ],
    ["jsonc", '{\n// comment\n"n": 1\n}', '{\n  // comment\n  "n": 1\n}'],
    ["css", ".a {\ncolor: red;\n}", ".a {\n  color: red;\n}"],
    [
      "html",
      '<div\nclass="entry"\nid="key"></div>',
      '<div\n  class="entry"\n  id="key"></div>',
    ],
    [
      "rust",
      'fn main() {\nprintln!("hi");\n}',
      'fn main() {\n    println!("hi");\n}',
    ],
  ])("uses the configured syntax rules for %s", (language, body, expected) => {
    expect(indent(`~~~${language}\n${body}\n~~~`)).toBe(
      `~~~${language}\n${expected}\n~~~`,
    );
  });

  it("rejects proposed changes that would alter JSX text whitespace", () => {
    expect(
      indent(
        "~~~jsx\nconst render = () => {\nreturn <div>\n  literal\n</div>;\n}\n~~~",
      ),
    ).toBe("unavailable");
  });

  it("rejects a change that would turn code into a closing Markdown fence", () => {
    expect(indent("~~~~js\n    ~~~~\n~~~~\n\n结尾")).toBe("unavailable");
  });

  it("does not guess an indentation language or edit across the outer block", () => {
    expect(indent("~~~text\n    hello\n~~~")).toBe("unsupported");
    const text = "开头\n\n~~~js\nfunction f() {\nline();\n}\n~~~";
    expect(indent(text, 0, text.indexOf("line") + 3)).toBe("selection");
  });
});
