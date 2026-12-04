import { Marked } from "marked";
import { expect, it } from "vitest";
import { createMarkdownMarkedExtension } from "./extensions.js";

it.each([false, true])(
  "renders a complete 10 MiB Unicode paragraph, formatted=%s",
  (formatted) => {
    const prefix = "中文🙂 " + "a".repeat(10 * 1024 * 1024);
    const source = prefix + (formatted ? "**b**" : "");
    const parser = new Marked({ async: false, gfm: true });
    parser.use(createMarkdownMarkedExtension(source));
    expect(parser.parse(source)).toBe(
      "<p>" + prefix + (formatted ? "<strong>b</strong>" : "") + "</p>\n",
    );
  },
);

it.each([
  "Title\n===\n",
  "Title\n---\n",
  "before\nsecond line\n===\nafter\n",
  "> quoted\n> ---\n",
  "- item\n  continued\n  ---\n",
  "中文🙂 **bold**\n\n[link](https://example.com)\n",
])("preserves Marked's multiline block tokens for %s", (source) => {
  const reference = new Marked({ async: false, gfm: true });
  const parser = new Marked({ async: false, gfm: true });
  parser.use(createMarkdownMarkedExtension(source));
  expect(parser.lexer(source)).toEqual(reference.lexer(source));
});
