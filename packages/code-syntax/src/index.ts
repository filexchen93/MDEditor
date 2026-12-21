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
import {
  c,
  cpp,
  csharp,
  java,
  kotlin,
} from "@codemirror/legacy-modes/mode/clike";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { go } from "@codemirror/legacy-modes/mode/go";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { xml } from "@codemirror/legacy-modes/mode/xml";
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
  { id: "xml", label: "XML", aliases: ["svg"] },
  { id: "css", label: "CSS", aliases: [] },
  { id: "python", label: "Python", aliases: ["py"] },
  { id: "bash", label: "Shell", aliases: ["sh", "shell", "zsh"] },
  { id: "powershell", label: "PowerShell", aliases: ["ps1", "pwsh", "ps"] },
  { id: "sql", label: "SQL", aliases: [] },
  { id: "yaml", label: "YAML", aliases: ["yml"] },
  { id: "toml", label: "TOML", aliases: [] },
  {
    id: "ini",
    label: "INI / Properties",
    aliases: ["properties", "conf", "cfg"],
  },
  { id: "rust", label: "Rust", aliases: ["rs"] },
  { id: "go", label: "Go", aliases: ["golang"] },
  { id: "c", label: "C", aliases: ["h"] },
  { id: "cpp", label: "C++", aliases: ["c++", "cc", "cxx", "hpp"] },
  { id: "java", label: "Java", aliases: [] },
  { id: "csharp", label: "C#", aliases: ["cs", "c#"] },
  { id: "kotlin", label: "Kotlin", aliases: ["kt", "kts"] },
  { id: "swift", label: "Swift", aliases: [] },
  { id: "ruby", label: "Ruby", aliases: ["rb"] },
  { id: "lua", label: "Lua", aliases: [] },
  { id: "dockerfile", label: "Dockerfile", aliases: ["docker"] },
  { id: "diff", label: "Diff", aliases: ["patch"] },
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
  ["xml", StreamLanguage.define(xml)],
  ["css", css().language],
  ["python", python().language],
  ["bash", StreamLanguage.define(shell)],
  ["powershell", StreamLanguage.define(powerShell)],
  ["sql", sql().language],
  ["yaml", yaml().language],
  ["toml", StreamLanguage.define(toml)],
  ["ini", StreamLanguage.define(properties)],
  ["rust", rust().language],
  ["go", StreamLanguage.define(go)],
  ["c", StreamLanguage.define(c)],
  ["cpp", StreamLanguage.define(cpp)],
  ["java", StreamLanguage.define(java)],
  ["csharp", StreamLanguage.define(csharp)],
  ["kotlin", StreamLanguage.define(kotlin)],
  ["swift", StreamLanguage.define(swift)],
  ["ruby", StreamLanguage.define(ruby)],
  ["lua", StreamLanguage.define(lua)],
  ["dockerfile", StreamLanguage.define(dockerFile)],
  ["diff", StreamLanguage.define(diff)],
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
export const codeTokenHighlighter = tagHighlighter(
  [
    {
      tag: [tags.keyword, tags.tagName, tags.deleted],
      class: "cm-code-keyword",
    },
    {
      tag: [tags.string, tags.special(tags.string), tags.inserted],
      class: "cm-code-string",
    },
    {
      tag: [tags.number, tags.bool, tags.null, tags.atom],
      class: "cm-code-literal",
    },
    {
      tag: [tags.comment, tags.lineComment, tags.blockComment],
      class: "cm-code-comment",
    },
    {
      tag: [
        tags.definition(tags.variableName),
        tags.propertyName,
        tags.attributeName,
        tags.typeName,
        tags.meta,
      ],
      class: "cm-code-definition",
    },
    { tag: tags.function(tags.variableName), class: "cm-code-function" },
  ],
  {
    // Scope code-token classes to embedded code grammars (including fenced
    // Markdown via `codeMarkdown`) so outer Markdown syntax such as link
    // brackets, heading markers, and YAML front matter (`tags.meta` /
    // `tags.processingInstruction`) never receive code-token spans.
    scope: (node) => node.prop(languageDataProp) !== markdownLanguage.data,
  },
);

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
