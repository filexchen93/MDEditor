import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import {
  decodeImageAttribute,
  parseHtmlImage,
  serializeHtmlImage,
  validImageWidth,
  type ImagePresentation,
} from "@mdeditor/markdown";
type Tree = ReturnType<typeof syntaxTree>;
type SyntaxNode = Tree["topNode"];

export interface MarkdownImageReference {
  readonly label: string;
  readonly definitionFrom: number;
  readonly definitionTo: number;
  readonly definition: string;
  readonly sourceFrom: number;
  readonly sourceTo: number;
  readonly images: number;
  readonly links: number;
  readonly complete: boolean;
}

interface ReferenceDefinition {
  readonly label: string;
  readonly from: number;
  readonly to: number;
  readonly sourceFrom: number;
  readonly sourceTo: number;
}

const referenceCache = new WeakMap<
  EditorState["doc"],
  {
    tree: Tree;
    complete: boolean;
    definitions: Map<string, ReferenceDefinition>;
    usages: Map<string, { images: number; links: number }>;
  }
>();

function referenceKey(label: string): string {
  return label.trim().replace(/\s+/gu, " ").toUpperCase();
}

function referenceLabel(state: EditorState, node: SyntaxNode): string | null {
  if (node.getChild("URL")) return null;
  const label = node.getChild("LinkLabel");
  if (label && label.to > label.from + 2)
    return state.doc.sliceString(label.from + 1, label.to - 1);
  const marks = node.getChildren("LinkMark");
  const opening = marks[0];
  const closing = marks.find(
    (mark) => state.doc.sliceString(mark.from, mark.to) === "]",
  );
  return opening && closing
    ? state.doc.sliceString(opening.to, closing.from)
    : null;
}

function references(state: EditorState) {
  const fullTree = ensureSyntaxTree(state, state.doc.length, 25);
  const tree = fullTree ?? syntaxTree(state);
  const cached = referenceCache.get(state.doc);
  if (cached?.tree === tree && cached.complete === (fullTree !== null))
    return cached;
  const definitions = new Map<string, ReferenceDefinition>();
  const usages = new Map<string, { images: number; links: number }>();
  tree.iterate({
    enter({ node }) {
      if (node.name === "LinkReference") {
        const label = node.getChild("LinkLabel");
        const url = node.getChild("URL");
        if (!label || !url) return false;
        const text = state.doc.sliceString(label.from + 1, label.to - 1);
        const key = referenceKey(text);
        // CommonMark resolves the first matching definition.
        if (!definitions.has(key))
          definitions.set(key, {
            label: text,
            from: node.from,
            to: node.to,
            sourceFrom: url.from,
            sourceTo: url.to,
          });
        return false;
      }
      if (node.name === "Image" || node.name === "Link") {
        const label = referenceLabel(state, node);
        if (label !== null) {
          const key = referenceKey(label);
          const count = usages.get(key) ?? { images: 0, links: 0 };
          if (node.name === "Image") count.images++;
          else count.links++;
          usages.set(key, count);
        }
      }
      return undefined;
    },
  });
  const result = { tree, complete: fullTree !== null, definitions, usages };
  referenceCache.set(state.doc, result);
  return result;
}

export interface MarkdownImageTarget {
  readonly format: "markdown" | "html";
  readonly presentation: ImagePresentation;
  readonly canAlign: boolean;
  readonly title: string | null;
  readonly height: string | null;
  readonly needsFollowingBlankLine: boolean;
  readonly from: number;
  readonly to: number;
  readonly markdown: string;
  readonly alt: string;
  readonly source: string | null;
  readonly altFrom: number;
  readonly altTo: number;
  readonly sourceFrom: number | null;
  readonly sourceTo: number | null;
  readonly reference: MarkdownImageReference | null;
  readonly referenceLabelFrom: number | null;
  readonly referenceLabelTo: number | null;
}

function imageCanAlign(state: EditorState, from: number, to: number): boolean {
  return (
    state.doc.sliceString(state.doc.lineAt(from).from, from).trim() === "" &&
    state.doc.sliceString(to, state.doc.lineAt(to).to).trim() === ""
  );
}

export function htmlImageAtRange(
  state: EditorState,
  from: number,
  to: number,
): MarkdownImageTarget | null {
  const parsed = parseHtmlImage(state.doc.sliceString(from, to));
  if (!parsed) return null;
  const start = from + parsed.from;
  const end = from + parsed.to;
  return {
    format: "html",
    presentation: { width: parsed.width, alignment: parsed.alignment },
    canAlign: imageCanAlign(state, start, end),
    title: parsed.title,
    height: parsed.height,
    needsFollowingBlankLine: false,
    from: start,
    to: end,
    markdown: state.sliceDoc(start, end),
    alt: parsed.alt,
    source: parsed.source,
    altFrom: start,
    altTo: start,
    sourceFrom: null,
    sourceTo: null,
    reference: null,
    referenceLabelFrom: null,
    referenceLabelTo: null,
  };
}

function imageSyntaxAtPosition(
  state: EditorState,
  position: number,
  tree: Tree,
  maximumHtmlLength = Infinity,
) {
  for (const bias of [-1, 1] as const) {
    let node = tree.resolve(position, bias);
    while (node.parent !== null && node.name !== "Image") node = node.parent;
    if (node.name === "Image") return { kind: "markdown", node } as const;
    let outer = tree.resolve(position, bias);
    while (
      outer.parent &&
      outer.name !== "HTMLBlock" &&
      outer.name !== "HTMLTag"
    )
      outer = outer.parent;
    if (
      (outer.name === "HTMLBlock" || outer.name === "HTMLTag") &&
      outer.to - outer.from <= maximumHtmlLength
    ) {
      const target = htmlImageAtRange(state, outer.from, outer.to);
      if (target && position >= target.from && position <= target.to)
        return { kind: "html", target } as const;
    }
  }
  return null;
}

/** Toolbar feedback uses only the parsed range, without resolving references. */
export function hasImageAtSelection(state: EditorState, tree: Tree): boolean {
  const { main, ranges } = state.selection;
  if (ranges.length !== 1) return false;
  const position = main.empty ? main.head : main.from + 1;
  const found = imageSyntaxAtPosition(state, position, tree, 32_768);
  const target = found?.kind === "markdown" ? found.node : found?.target;
  return Boolean(target && main.from >= target.from && main.to <= target.to);
}

export function markdownImageAtPosition(
  state: EditorState,
  position: number,
): MarkdownImageTarget | null {
  const tree =
    ensureSyntaxTree(state, Math.min(state.doc.length, position + 1), 50) ??
    syntaxTree(state);
  const found = imageSyntaxAtPosition(state, position, tree);
  if (!found) return null;
  if (found.kind === "html") return found.target;
  const { node } = found;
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
  const label = url ? null : referenceLabel(state, node);
  const lookup = label === null ? null : references(state);
  const definition =
    label === null ? null : lookup?.definitions.get(referenceKey(label));
  const usage = label === null ? null : lookup?.usages.get(referenceKey(label));
  const reference = definition
    ? {
        label: definition.label,
        definitionFrom: definition.from,
        definitionTo: definition.to,
        definition: state.doc.sliceString(definition.from, definition.to),
        sourceFrom: definition.sourceFrom,
        sourceTo: definition.sourceTo,
        images: usage?.images ?? 1,
        links: usage?.links ?? 0,
        complete: lookup?.complete ?? false,
      }
    : null;
  const labelNode = node.getChild("LinkLabel");
  const titleNode = node.getChild("LinkTitle");
  const rawTitle = titleNode
    ? state.sliceDoc(titleNode.from, titleNode.to)
    : reference
      ? state.doc.sliceString(reference.sourceTo, reference.definitionTo).trim()
      : "";
  const title =
    rawTitle.length >= 2
      ? decodeImageAttribute(
          rawTitle.slice(1, -1).replaceAll(/\\([!-/:-@[-`{-~])/gu, "$1"),
        )
      : null;
  return {
    format: "markdown",
    presentation: { width: null, alignment: "default" },
    canAlign:
      imageCanAlign(state, node.from, node.to) &&
      node.parent?.from === node.from &&
      node.parent.to === node.to,
    title,
    height: null,
    needsFollowingBlankLine:
      imageCanAlign(state, node.from, node.to) &&
      node.parent?.from === node.from &&
      node.parent.to > node.to,
    from: node.from,
    to: node.to,
    markdown,
    alt: state
      .sliceDoc(opening.to, closing.from)
      .replaceAll(/\\([\\[\]])/gu, "$1"),
    source:
      url !== null
        ? state.sliceDoc(url.from, url.to).replace(/^<|>$/gu, "")
        : definition
          ? state.doc
              .sliceString(definition.sourceFrom, definition.sourceTo)
              .replace(/^<|>$/gu, "")
          : null,
    altFrom: opening.to,
    altTo: closing.from,
    sourceFrom,
    sourceTo,
    reference,
    referenceLabelFrom: url ? null : (labelNode?.from ?? node.to),
    referenceLabelTo: url ? null : (labelNode?.to ?? node.to),
  };
}

export function createMarkdownImageEdit(
  state: EditorState,
  target: MarkdownImageTarget,
  alt: string,
  source?: string,
  scope: "current" | "definition" = "current",
  presentation?: ImagePresentation,
): TransactionSpec | null {
  if (
    state.readOnly ||
    state.sliceDoc(target.from, target.to) !== target.markdown ||
    /[\r\n]/u.test(alt)
  )
    return null;
  const layout = presentation ?? target.presentation;
  if (
    !validImageWidth(layout.width) ||
    !["default", "left", "center", "right"].includes(layout.alignment) ||
    (layout.alignment !== "default" && !target.canAlign)
  )
    return null;
  const layoutChanged =
    layout.width !== target.presentation.width ||
    layout.alignment !== target.presentation.alignment;
  if (target.format === "html" || layoutChanged) {
    if (scope === "definition") return null;
    const url = source?.trim() ?? target.source;
    if (
      !url ||
      /[<>\r\n]/u.test(url) ||
      /^(?:javascript:|file:|vbscript:)/iu.test(url)
    )
      return null;
    const decodedSource = (
      target.format === "markdown" && source === undefined
        ? decodeImageAttribute(url)
        : url
    )?.trim();
    if (
      !decodedSource ||
      /^(?:javascript:|file:|vbscript:)/iu.test(decodedSource)
    )
      return null;
    for (const character of decodedSource)
      if (character.charCodeAt(0) < 32) return null;
    for (const character of alt) if (character.charCodeAt(0) < 32) return null;
    const insert =
      serializeHtmlImage({
        source: decodedSource,
        alt:
          target.format === "markdown"
            ? (decodeImageAttribute(alt) ?? alt)
            : alt,
        title: target.title,
        height: layoutChanged ? null : target.height,
        width: layout.width,
        alignment: layout.alignment,
      }) + (target.needsFollowingBlankLine ? state.lineBreak : "");
    return {
      changes: { from: target.from, to: target.to, insert },
      userEvent: "input.image",
      annotations: isolateHistory.of("full"),
    };
  }
  const escapedAlt = alt.replaceAll(/([\\[\]])/gu, "\\$1");
  const changes = [
    { from: target.altFrom, to: target.altTo, insert: escapedAlt },
  ];
  // Renaming the description of a shortcut/collapsed image must not silently
  // change the shared key. Expand only its label to retain the original target.
  if (
    target.reference &&
    alt !== target.alt &&
    target.referenceLabelFrom !== null &&
    target.referenceLabelTo !== null
  ) {
    const oldLabel = state.doc.sliceString(
      target.referenceLabelFrom,
      target.referenceLabelTo,
    );
    if (oldLabel === "" || oldLabel === "[]")
      changes.push({
        from: target.referenceLabelFrom,
        to: target.referenceLabelTo,
        insert: `[${target.reference.label}]`,
      });
  }
  if (source !== undefined) {
    const trimmed = source.trim();
    if (
      trimmed === "" ||
      [...trimmed].some((character) => (character.codePointAt(0) ?? 0) <= 32) ||
      /[<>]/u.test(trimmed) ||
      !/^(?!javascript:|file:|vbscript:)/iu.test(trimmed)
    )
      return null;
    if (scope === "definition") {
      const reference = target.reference;
      if (
        !reference?.complete ||
        state.doc.sliceString(
          reference.definitionFrom,
          reference.definitionTo,
        ) !== reference.definition
      )
        return null;
      const fresh = markdownImageAtPosition(state, target.from + 2)?.reference;
      if (
        !fresh?.complete ||
        fresh.definitionFrom !== reference.definitionFrom ||
        fresh.images !== reference.images ||
        fresh.links !== reference.links
      )
        return null;
      const previous = state.doc.sliceString(
        reference.sourceFrom,
        reference.sourceTo,
      );
      changes.push({
        from: reference.sourceFrom,
        to: reference.sourceTo,
        insert: previous.startsWith("<")
          ? `<${trimmed}>`
          : trimmed.replaceAll("(", "%28").replaceAll(")", "%29"),
      });
      changes.sort((left, right) => left.from - right.from);
      return { changes, userEvent: "input.image.shared" };
    }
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
  changes.sort((left, right) => left.from - right.from);
  return { changes, userEvent: "input.image" };
}
