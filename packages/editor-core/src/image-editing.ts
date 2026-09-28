import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, TransactionSpec } from "@codemirror/state";

export interface MarkdownImageTarget {
  readonly from: number;
  readonly to: number;
  readonly markdown: string;
  readonly alt: string;
  readonly source: string | null;
  readonly altFrom: number;
  readonly altTo: number;
  readonly sourceFrom: number | null;
  readonly sourceTo: number | null;
}

export function markdownImageAtPosition(
  state: EditorState,
  position: number,
): MarkdownImageTarget | null {
  const tree =
    ensureSyntaxTree(state, Math.min(state.doc.length, position + 1), 50) ??
    syntaxTree(state);
  for (const bias of [-1, 1] as const) {
    let node = tree.resolveInner(position, bias);
    while (node.parent !== null && node.name !== "Image") node = node.parent;
    if (node.name !== "Image") continue;
    const markdown = state.sliceDoc(node.from, node.to);
    const marks = node.getChildren("LinkMark");
    const opening = marks.find(
      (mark) => state.sliceDoc(mark.from, mark.to) === "![",
    );
    const closing = marks.find(
      (mark) => state.sliceDoc(mark.from, mark.to) === "]",
    );
    if (opening === undefined || closing === undefined) return null;
    const url = node.getChild("URL");
    const sourceFrom = url?.from ?? null;
    const sourceTo = url?.to ?? null;
    return {
      from: node.from,
      to: node.to,
      markdown,
      alt: state
        .sliceDoc(opening.to, closing.from)
        .replaceAll(/\\([\\[\]])/gu, "$1"),
      source:
        url === null
          ? null
          : state.sliceDoc(url.from, url.to).replace(/^<|>$/gu, ""),
      altFrom: opening.to,
      altTo: closing.from,
      sourceFrom,
      sourceTo,
    };
  }
  return null;
}

export function createMarkdownImageEdit(
  state: EditorState,
  target: MarkdownImageTarget,
  alt: string,
  source?: string,
): TransactionSpec | null {
  if (
    state.readOnly ||
    state.sliceDoc(target.from, target.to) !== target.markdown ||
    /[\r\n]/u.test(alt)
  )
    return null;
  const escapedAlt = alt.replaceAll(/([\\[\]])/gu, "\\$1");
  const changes = [
    { from: target.altFrom, to: target.altTo, insert: escapedAlt },
  ];
  if (source !== undefined) {
    const trimmed = source.trim();
    if (
      trimmed === "" ||
      [...trimmed].some((character) => (character.codePointAt(0) ?? 0) <= 32) ||
      /[<>]/u.test(trimmed) ||
      !/^(?!javascript:|file:|vbscript:)/iu.test(trimmed)
    )
      return null;
    if (target.sourceFrom === null || target.sourceTo === null) {
      return {
        changes: {
          from: target.from,
          to: target.to,
          insert: `![${escapedAlt}](<${trimmed}>)`,
        },
        userEvent: "input.image",
      };
    }
    const previous = state.sliceDoc(target.sourceFrom, target.sourceTo);
    changes.push({
      from: target.sourceFrom,
      to: target.sourceTo,
      insert: previous.startsWith("<")
        ? `<${trimmed}>`
        : trimmed.replaceAll("(", "%28").replaceAll(")", "%29"),
    });
  }
  return { changes, userEvent: "input.image" };
}
