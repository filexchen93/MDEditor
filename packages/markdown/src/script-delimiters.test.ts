import { Marked } from "marked";
import { expect, it } from "vitest";
import { createMarkdownMarkedExtension } from "./extensions.js";
import { createMarkdownProfile, defaultMarkdownProfile } from "./profile.js";

const enabled = createMarkdownProfile({ scriptDelimiters: true });

function render(source: string, profile = enabled) {
  const parser = new Marked({ async: false, gfm: true });
  parser.use(createMarkdownMarkedExtension(source, profile));
  return parser.parse(source);
}

it("recognizes Typora spans, escaped spaces, and Unicode only when enabled", () => {
  const source = "X^2^ H~2~O X~long\\ text~ x^中文🙂^";
  expect(render(source)).toBe(
    "<p>X<sup>2</sup> H<sub>2</sub>O X<sub>long text</sub> x<sup>中文🙂</sup></p>\n",
  );
  expect(render(source, defaultMarkdownProfile)).not.toMatch(/<sup>|<sub>/u);
});

it("leaves strikethrough, unmatched markers, code, and link targets with their original meanings", () => {
  const source =
    "~~done~~ ^two words^ ~two words~ \\^2^ `X^2^ H~2~O` [ref](a~bc~.md)\n\n~~~text\nX^2^\n~~~";
  const html = render(source);
  expect(html).not.toMatch(/<sup>|<sub>/u);
  expect(html).toContain("<del>done</del> ^two words^ ~two words~ ^2^");
  expect(html).toContain("<code>X^2^ H~2~O</code>");
  expect(html).toContain('<a href="a~bc~.md">ref</a>');
  expect(html).toContain('<pre><code class="language-text">X^2^');
});

it("escapes script text and preserves literal punctuation", () => {
  expect(render("X^n\\^2^ X~&amp;~ X^\\<tag\\>^")).toBe(
    "<p>X<sup>n^2</sup> X<sub>&amp;amp;</sub> X<sup>&lt;tag&gt;</sup></p>\n",
  );
});
