import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { yaml } from "@codemirror/lang-yaml";
import {
  defineLanguageFacet,
  languageDataProp,
  Language,
  StreamLanguage,
} from "@codemirror/language";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import {
  highlightTree,
  styleTags,
  tagHighlighter,
  tags,
} from "@lezer/highlight";
import type { MarkdownParser } from "@lezer/markdown";

const definitions = [
  { id: "text", label: "纯文本", aliases: ["txt", "plain", "plaintext"] },
  { id: "javascript", label: "JavaScript", aliases: ["js", "jsx"] },
  { id: "typescript", label: "TypeScript", aliases: ["ts", "tsx"] },
  { id: "json", label: "JSON", aliases: [] },
  { id: "jsonc", label: "JSON（带注释）", aliases: [] },
  { id: "html", label: "HTML", aliases: ["htm"] },
  { id: "css", label: "CSS", aliases: [] },
  { id: "python", label: "Python", aliases: ["py"] },
  { id: "bash", label: "Shell", aliases: ["sh", "shell", "zsh"] },
  { id: "sql", label: "SQL", aliases: [] },
  { id: "yaml", label: "YAML", aliases: ["yml"] },
  { id: "rust", label: "Rust", aliases: ["rs"] },
  { id: "markdown", label: "Markdown", aliases: ["md"] },
] as const;

export const codeLanguageChoices = Object.freeze(
  definitions.map(({ id, label }) => Object.freeze({ id, label })),
);
export type CodeLanguageId = (typeof definitions)[number]["id"];

const aliases = new Map<string, CodeLanguageId>();
for (const definition of definitions)
  for (const alias of [definition.id, ...definition.aliases])
    aliases.set(alias, definition.id);

const js = javascript({ jsx: true }).language;
// Give Markdown *inside a code fence* code token tags. The outer document's
// heading/emphasis tags keep their existing document-theme presentation.
const codeMarkdownData = defineLanguageFacet();
const codeMarkdown = new Language(
  codeMarkdownData,
  (markdownLanguage.parser as MarkdownParser).configure([
    {
      props: [
        languageDataProp.add({ Document: codeMarkdownData }),
        styleTags({
          "ATXHeading1 ATXHeading2 ATXHeading3 ATXHeading4 ATXHeading5 ATXHeading6 SetextHeading1 SetextHeading2":
            tags.definition(tags.variableName),
          "StrongEmphasis/...": tags.keyword,
          "Emphasis/... InlineCode/...": tags.string,
          "Link/...": tags.function(tags.variableName),
        }),
      ],
    },
  ]),
  [],
  "CodeMarkdown",
);
const languages: ReadonlyMap<CodeLanguageId, Language> = new Map([
  ["javascript", js],
  ["typescript", javascript({ jsx: true, typescript: true }).language],
  ["json", json().language],
  ["jsonc", javascript().language],
  ["html", html().language],
  ["css", css().language],
  ["python", python().language],
  ["bash", StreamLanguage.define(shell)],
  ["sql", sql().language],
  ["yaml", yaml().language],
  ["rust", rust().language],
  ["markdown", codeMarkdown],
]);

/** Only the first info word selects a language; metadata is never interpreted. */
export function codeLanguageId(
  info: string | undefined,
): CodeLanguageId | null {
  const word = /^\s*(\S+)/u.exec(info ?? "")?.[1]?.toLowerCase();
  return word === undefined ? null : (aliases.get(word) ?? null);
}

export function codeLanguageForInfo(info: string): Language | null {
  const id = codeLanguageId(info);
  return id === null ? null : (languages.get(id) ?? null);
}

// Stable, application-owned class names. No document text can become a class.
export const codeTokenHighlighter = tagHighlighter([
  { tag: [tags.keyword, tags.tagName], class: "cm-code-keyword" },
  { tag: [tags.string, tags.special(tags.string)], class: "cm-code-string" },
  { tag: [tags.number, tags.bool, tags.null], class: "cm-code-literal" },
  { tag: [tags.lineComment, tags.blockComment], class: "cm-code-comment" },
  {
    tag: [
      tags.definition(tags.variableName),
      tags.propertyName,
      tags.attributeName,
      tags.typeName,
    ],
    class: "cm-code-definition",
  },
  { tag: tags.function(tags.variableName), class: "cm-code-function" },
]);

export const codeHighlightLimits = Object.freeze({
  charactersPerBlock: 64 * 1024,
  charactersPerDocument: 256 * 1024,
  blocksPerDocument: 128,
  spansPerBlock: 8192,
  spansPerDocument: 16384,
  millisecondsPerBlock: 50,
  millisecondsPerDocument: 160,
});

export interface CodeHighlightSpan {
  readonly from: number;
  readonly to: number;
  readonly className: string;
}

/** Pure presentation ranges in UTF-16 offsets; null means an intact text fallback. */
export function highlightCode(
  source: string,
  info: string | undefined,
  timeBudget: number = codeHighlightLimits.millisecondsPerBlock,
): readonly CodeHighlightSpan[] | null {
  if (source.length > codeHighlightLimits.charactersPerBlock) return null;
  const id = codeLanguageId(info);
  const language = id === null ? undefined : languages.get(id);
  if (language === undefined) return null;
  const budget = Math.min(timeBudget, codeHighlightLimits.millisecondsPerBlock);
  if (!(budget > 0)) return null;
  const deadline = performance.now() + budget;
  try {
    const parse = language.parser.startParse(source);
    let tree = parse.advance();
    while (tree === null && performance.now() < deadline)
      tree = parse.advance();
    if (tree === null || performance.now() >= deadline) return null;
    const spans: CodeHighlightSpan[] = [];
    highlightTree(tree, codeTokenHighlighter, (from, to, className) => {
      if (
        spans.length === codeHighlightLimits.spansPerBlock ||
        performance.now() >= deadline
      )
        throw new Error("Code highlighting presentation budget exhausted");
      spans.push({ from, to, className });
    });
    return spans;
  } catch {
    return null;
  }
}
