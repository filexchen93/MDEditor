import { ensureSyntaxTree } from "@codemirror/language";
import { syntaxTreeAt } from "./syntax-context.js";
import {
  Annotation,
  EditorSelection,
  Facet,
  Text,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import type { SyntaxNode } from "@lezer/common";
import { containerBreakText } from "./container-prefix.js";

export interface CodeFenceRange {
  readonly from: number;
  readonly to: number;
}
export interface CodeFenceInfoTarget extends CodeFenceRange {
  readonly info: string;
  readonly marker: "`" | "~";
}
interface Snapshot {
  readonly document: Text;
  readonly selection: EditorSelection;
  readonly infoFrom: number;
  readonly infoTo: number;
  readonly bodyAt: number;
  readonly adjacentToFence: boolean;
}
const snapshots = new WeakMap<CodeFenceInfoTarget, Snapshot>();
export const requestCodeFenceInfo = Facet.define<
  ((range: CodeFenceRange) => void) | null,
  ((range: CodeFenceRange) => void) | null
>({ combine: (values) => values[0] ?? null });

interface CodeFenceDefaults {
  readonly language: string;
  readonly fromTyping: boolean;
}

export const codeFenceDefaults = Facet.define<
  CodeFenceDefaults,
  CodeFenceDefaults
>({
  combine: (values) => values[0] ?? { language: "", fromTyping: false },
});
export const usedCodeFenceLanguage = Annotation.define<string>();

export function reusableCodeLanguage(info: unknown): string {
  if (typeof info !== "string") return "";
  const language = /^\s*(\S+)/u.exec(info)?.[1]?.toLowerCase() ?? "";
  return /^[a-z0-9][a-z0-9_+.#-]{0,63}$/u.test(language) &&
    !/^(?:mermaid|math|katex|latex)$/u.test(language)
    ? language
    : "";
}

function ancestor(node: SyntaxNode | null): SyntaxNode | null {
  while (node && node.name !== "FencedCode") node = node.parent;
  return node;
}

export function prepareTypedCodeFenceEnter(
  state: EditorState,
): { readonly recent?: string; readonly transaction?: TransactionSpec } | null {
  const { main, ranges } = state.selection;
  if (state.readOnly || !main.empty || ranges.length !== 1) return null;
  const row = state.doc.lineAt(main.head);
  if (
    main.head !== row.to ||
    row.length > 4096 ||
    !/(?:`{3,}|~{3,})/u.test(row.text)
  )
    return null;
  const tree = ensureSyntaxTree(
    state,
    Math.min(state.doc.length, row.to + 1),
    30,
  );
  if (!tree) return null;
  const node = ancestor(tree.resolve(main.head, -1));
  const opening = node?.getChild("CodeMark");
  if (!node || !opening || opening.from < row.from || opening.to > row.to)
    return null;
  const info = node.getChild("CodeInfo");
  if (info) {
    const recent = reusableCodeLanguage(state.sliceDoc(info.from, info.to));
    return recent ? { recent } : null;
  }

  const { language, fromTyping } = state.facet(codeFenceDefaults);
  if (
    !fromTyping ||
    !language ||
    (node.lastChild?.name === "CodeMark" && node.lastChild.from > opening.from)
  )
    return null;
  const suffix =
    containerBreakText(state, node, "line") ??
    `\n${state.sliceDoc(row.from, opening.from)}`;
  const insert = Text.of(
    `${language}${state.sliceDoc(opening.to, row.to)}${suffix}`.split("\n"),
  );
  return {
    transaction: {
      changes: { from: opening.to, to: row.to, insert },
      selection: EditorSelection.cursor(opening.to + insert.length),
      annotations: [
        isolateHistory.of("full"),
        usedCodeFenceLanguage.of(language),
      ],
      userEvent: "input.code-fence-start",
      scrollIntoView: true,
    },
  };
}
function selectedFence(state: EditorState): SyntaxNode | null {
  const range = state.selection.main,
    tree = syntaxTreeAt(state, range.to),
    node =
      ancestor(tree.resolve(range.head, -1)) ??
      ancestor(tree.resolve(range.head, 1));
  return node && range.from >= node.from && range.to <= node.to ? node : null;
}
export function canEditCodeFenceInfo(state: EditorState): boolean {
  return !state.readOnly && selectedFence(state) !== null;
}
export function isCodeFenceRange(
  state: EditorState,
  range: CodeFenceRange,
): boolean {
  if (range.from < 0 || range.to > state.doc.length || range.from > range.to)
    return false;
  const node = ancestor(syntaxTreeAt(state, range.to).resolve(range.from, 1));
  return node !== null && node.from === range.from && node.to === range.to;
}
export function prepareCodeFenceInfo(
  state: EditorState,
  range?: CodeFenceRange,
): CodeFenceInfoTarget | null {
  if (state.readOnly) return null;
  const position = range?.from ?? state.selection.main.head;
  if (position < 0 || position > state.doc.length) return null;
  const tree = ensureSyntaxTree(
    state,
    Math.min(state.doc.length, position + 1),
    50,
  );
  if (!tree) return null;
  const node =
    ancestor(tree.resolve(position, range ? 1 : -1)) ??
    (!range ? ancestor(tree.resolve(position, 1)) : null);
  if (
    !node ||
    (range && (node.from !== range.from || node.to !== range.to)) ||
    (!range &&
      (state.selection.main.from < node.from ||
        state.selection.main.to > node.to))
  )
    return null;
  const opening = node.getChild("CodeMark");
  if (!opening) return null;
  const info = node.getChild("CodeInfo"),
    marker = state.sliceDoc(opening.from, opening.from + 1);
  if (marker !== "`" && marker !== "~") return null;
  const target = Object.freeze({
    from: node.from,
    to: node.to,
    info: info ? state.sliceDoc(info.from, info.to) : "",
    marker,
  });
  snapshots.set(target, {
    document: state.doc,
    selection: state.selection,
    infoFrom: info?.from ?? opening.to,
    infoTo: info?.to ?? opening.to,
    adjacentToFence: (info?.from ?? opening.to) === opening.to,
    bodyAt:
      node.getChild("CodeText")?.from ?? state.doc.lineAt(opening.from).to,
  });
  return target;
}
export function validateCodeFenceInfo(
  target: CodeFenceInfoTarget,
  info: string,
): string | null {
  if (info === target.info) return null;
  if (info.length > 4096) return "围栏信息请控制在 4096 个字符以内。";
  if (
    Array.from(info).some((character) => {
      const code = character.charCodeAt(0);
      return (
        (code < 32 && code !== 9) ||
        code === 127 ||
        code === 0x2028 ||
        code === 0x2029
      );
    })
  )
    return "语言和附加信息只能使用单行文字。";
  if (target.marker === "`" && info.includes("`"))
    return "反引号围栏的信息中不能包含反引号。";
  return null;
}
/** Quick language choices replace only the first token; authored metadata stays. */
export function replaceCodeFenceLanguage(
  info: string,
  language: string,
): string {
  if (!language) return "";
  const word = /\S+/u.exec(info);
  return word
    ? info.slice(0, word.index) +
        language +
        info.slice(word.index + word[0].length)
    : language + info;
}
export function createCodeFenceSelectionRestore(
  state: EditorState,
  target: CodeFenceInfoTarget,
): TransactionSpec | null {
  const snapshot = snapshots.get(target);
  return snapshot?.document === state.doc
    ? { selection: snapshot.selection }
    : null;
}
export function createCodeFenceInfoEdit(
  state: EditorState,
  target: CodeFenceInfoTarget,
  info: string,
): TransactionSpec | null {
  const snapshot = snapshots.get(target);
  if (
    state.readOnly ||
    snapshot?.document !== state.doc ||
    validateCodeFenceInfo(target, info) !== null
  )
    return null;
  if (info === target.info) return { selection: snapshot.selection };
  // A tilde-leading identifier must not extend an immediately adjacent fence.
  const replacement =
    (target.marker === "~" && snapshot.adjacentToFence && info.startsWith("~")
      ? " "
      : "") + info;
  let prefix = 0,
    suffix = 0;
  while (
    prefix < target.info.length &&
    prefix < replacement.length &&
    target.info[prefix] === replacement[prefix]
  )
    prefix++;
  while (
    suffix < target.info.length - prefix &&
    suffix < replacement.length - prefix &&
    target.info[target.info.length - 1 - suffix] ===
      replacement[replacement.length - 1 - suffix]
  )
    suffix++;
  const changes = state.changes({
    from: snapshot.infoFrom + prefix,
    to: snapshot.infoTo - suffix,
    insert: replacement.slice(prefix, replacement.length - suffix),
  });
  let selection = snapshot.selection.map(changes);
  if (
    snapshot.selection.main.from < target.from ||
    snapshot.selection.main.to > target.to
  )
    selection = EditorSelection.create(
      selection.ranges.map((range, index) =>
        index === selection.mainIndex
          ? EditorSelection.cursor(changes.mapPos(snapshot.bodyAt, 1))
          : range,
      ),
      selection.mainIndex,
    );
  return {
    changes,
    selection,
    scrollIntoView: true,
    userEvent: "input.code-language",
    annotations: isolateHistory.of("full"),
  };
}
