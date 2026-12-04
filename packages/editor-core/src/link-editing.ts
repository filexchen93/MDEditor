import {
  ensureSyntaxTree,
  syntaxTree,
  syntaxTreeAvailable,
} from "@codemirror/language";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTreeAt } from "./syntax-context.js";
import { lineContentStart } from "./container-prefix.js";
import {
  EditorSelection,
  Facet,
  type EditorState,
  type SelectionRange,
  type TransactionSpec,
} from "@codemirror/state";
import { isolateHistory } from "@codemirror/commands";
import { decodeImageAttribute } from "@mdeditor/markdown";
import { protectedMathRanges } from "./editing-context.js";
import { textStyleNodeBits } from "./inline-formatting.js";
import {
  footnoteMarkerAt,
  footnoteMarkers,
  startsWithFootnoteReference,
} from "./footnote-markers.js";

export interface MarkdownLinkTarget {
  readonly from: number;
  readonly to: number;
  readonly markdown: string;
  readonly existing: boolean;
  readonly label: string;
  readonly rawLabel: string;
  readonly source: string;
  readonly title: string;
  readonly referenceLabel: string | null;
}

export function escapeMarkdownLinkLabel(label: string): string {
  return label
    .replaceAll("&", "&amp;")
    .replaceAll(/([\\`*_[\]~|<>])/gu, "\\$1")
    .replace(/^\^/u, "\\^");
}

function decode(text: string): string {
  const unescaped = text.replaceAll(/\\([!-/:-@[-`{-~])/gu, "$1");
  return decodeImageAttribute(unescaped) ?? unescaped;
}

function visibleLabel(
  state: EditorState,
  from: number,
  to: number,
  tree: ReturnType<typeof syntaxTree>,
): string {
  const omitted: { from: number; to: number }[] = [];
  tree.iterate({
    from,
    to,
    enter(part) {
      if (part.name.endsWith("Mark") && part.from >= from && part.to <= to)
        omitted.push({ from: part.from, to: part.to });
    },
  });
  let label = "";
  let start = from;
  for (const mark of omitted) {
    label += state.sliceDoc(start, mark.from);
    start = mark.to;
  }
  return decode(label + state.sliceDoc(start, to));
}

export function validateLinkSource(source: string): string | null {
  const value = decode(source).trim();
  if (!value) return "请输入链接地址。";
  if (
    /[<>]/u.test(value) ||
    Array.from(value).some((character) => {
      const code = character.codePointAt(0)!;
      return code <= 0x1f || code === 0x7f;
    })
  )
    return "地址不能包含换行、控制字符或尖括号。";
  const scheme = /^([a-z][a-z\d+.-]*):/iu.exec(value)?.[1]?.toLowerCase();
  if (scheme && !["http", "https", "mailto"].includes(scheme))
    return "请使用网页、邮箱、相对文件路径或文内锚点。";
  if (scheme === "http" || scheme === "https") {
    try {
      const url = new URL(value);
      if (!url.hostname || !/^https?:\/\//iu.test(value))
        return "请输入完整网页地址，例如 https://example.com。";
    } catch {
      return "请输入完整网页地址，例如 https://example.com。";
    }
  }
  if (scheme === "mailto" && value.slice(scheme.length + 1).trim() === "")
    return "请补全邮箱地址。";
  return null;
}

export const workspaceLinkAddressCheck = Facet.define<
  (address: string) => boolean,
  ((address: string) => boolean) | undefined
>({ combine: (values) => values[0] });

export function linkAddressFromClipboard(
  text: string,
  isWorkspaceAddress?: (address: string) => boolean,
): string | null {
  let address = text.trim();
  if (!address || address.length > 4096 || /[\r\n]/u.test(address)) return null;
  if (/^www\.[^\s.]+\.[^\s.]/iu.test(address)) address = "https://" + address;
  const explicit = /^(?:https?:\/\/|mailto:|#[^\s#])/iu.test(address);
  if (explicit ? /\s/u.test(address) : !isWorkspaceAddress?.(address))
    return null;
  if (address.startsWith("#")) {
    try {
      decodeURIComponent(address);
    } catch {
      return null;
    }
  }
  return validateLinkSource(address) === null ? address : null;
}

export function markdownLinkAtPosition(
  state: EditorState,
  position: number,
  throughImages = false,
  parsedTree?: ReturnType<typeof syntaxTree>,
): MarkdownLinkTarget | null {
  const tree =
    parsedTree ??
    ensureSyntaxTree(state, Math.min(state.doc.length, position + 1), 50) ??
    syntaxTree(state);
  return linkAtPosition(state, position, throughImages, tree, !parsedTree);
}

function linkAtPosition(
  state: EditorState,
  position: number,
  throughImages: boolean,
  tree: ReturnType<typeof syntaxTree>,
  parseReferences = true,
): MarkdownLinkTarget | null {
  if (footnoteMarkerAt(state, position, tree)) return null;
  for (const bias of [-1, 1] as const) {
    let node = tree.resolve(position, bias);
    while (
      node.parent &&
      ![
        "Link",
        "Autolink",
        ...(throughImages ? [] : ["Image"]),
        "InlineCode",
        "FencedCode",
        "CodeBlock",
      ].includes(node.name)
    )
      node = node.parent;
    if (node.name === "Autolink") {
      const raw = state.sliceDoc(node.from + 1, node.to - 1);
      return {
        from: node.from,
        to: node.to,
        markdown: state.sliceDoc(node.from, node.to),
        existing: true,
        label: raw,
        rawLabel: raw,
        source: raw.includes(":") ? raw : `mailto:${raw}`,
        title: "",
        referenceLabel: null,
      };
    }
    if (node.name !== "Link") continue;
    if (startsWithFootnoteReference(state, node)) return null;
    const marks = node.getChildren("LinkMark");
    const opening = marks.find(
      (mark) => state.sliceDoc(mark.from, mark.to) === "[",
    );
    const closing = marks.find(
      (mark) => state.sliceDoc(mark.from, mark.to) === "]",
    );
    if (!opening || !closing) continue;
    const rawLabel = state.sliceDoc(opening.to, closing.from);
    // Preserve rich label Markdown verbatim when the label is unchanged.
    const label = visibleLabel(state, opening.to, closing.from, tree);
    let url = node.getChild("URL");
    let title = node.getChild("LinkTitle");
    const reference = url
      ? null
      : node.getChild("LinkLabel")
        ? state.sliceDoc(
            node.getChild("LinkLabel")!.from + 1,
            node.getChild("LinkLabel")!.to - 1,
          ) || rawLabel
        : rawLabel;
    if (reference !== null) {
      const full = parseReferences
        ? (ensureSyntaxTree(state, state.doc.length, 25) ?? tree)
        : tree;
      const key = (text: string) =>
        decode(text).trim().replace(/\s+/gu, " ").toUpperCase();
      full.iterate({
        enter(part) {
          if (part.name !== "LinkReference" || url) return;
          const ref = part.node.getChild("LinkLabel");
          if (
            ref &&
            key(state.sliceDoc(ref.from + 1, ref.to - 1)) === key(reference)
          ) {
            url = part.node.getChild("URL");
            title = part.node.getChild("LinkTitle");
          }
          return false;
        },
      });
    }
    return {
      from: node.from,
      to: node.to,
      markdown: state.sliceDoc(node.from, node.to),
      existing: true,
      label,
      rawLabel,
      source: url
        ? decode(state.sliceDoc(url.from, url.to).replace(/^<|>$/gu, ""))
        : "",
      title: title ? decode(state.sliceDoc(title.from + 1, title.to - 1)) : "",
      referenceLabel: reference,
    };
  }
  return null;
}

export function prepareMarkdownLink(
  state: EditorState,
  range = state.selection.main,
): MarkdownLinkTarget | null {
  if (
    footnoteMarkers(
      state,
      range.from,
      range.to,
      syntaxTreeAt(state, range.to),
    ).some((marker) =>
      range.empty
        ? range.head >= marker.from && range.head <= marker.to
        : range.from < marker.to && range.to > marker.from,
    )
  )
    return null;
  const multiline =
    state.doc.lineAt(range.from).number !== state.doc.lineAt(range.to).number;
  // A single-line backward selection needs its trailing context too. For a
  // multiline range only look up an existing link at the head, as before;
  // a new link cannot contain that range and needs no document-tail parsing.
  const upto = multiline ? range.head : range.to;
  const tree =
    ensureSyntaxTree(state, Math.min(state.doc.length, upto + 1), 50) ??
    syntaxTreeAt(state, upto);
  const existing = linkAtPosition(state, range.head, false, tree);
  if (existing && range.from >= existing.from && range.to <= existing.to)
    return existing;
  if (multiline) return null;
  // The existing lookup may finish parsing before the language publishes it.
  // Do not infer a writable prose target from an unfinished range.
  if (!syntaxTreeAvailable(state, range.to)) return null;
  if (/[\r\n]/u.test(state.sliceDoc(range.from, range.to))) return null;
  let node = tree.resolve(range.head, range.empty ? 1 : -1);
  while (node.parent) {
    if (
      ["Image", "Link", "InlineCode", "FencedCode", "CodeBlock"].includes(
        node.name,
      )
    )
      return null;
    node = node.parent;
  }
  let from = range.from;
  let to = range.to;
  if (!range.empty) {
    let invalid = false;
    tree.iterate({
      from,
      to,
      enter(part) {
        if (
          [
            "Link",
            "Autolink",
            "Image",
            "InlineCode",
            "FencedCode",
            "CodeBlock",
          ].includes(part.name)
        )
          invalid = true;
        if (part.name === "TableRow" || part.name === "TableHeader") {
          if (
            !part.node
              .getChildren("TableCell")
              .some((cell) => from >= cell.from && to <= cell.to)
          )
            invalid = true;
        }
      },
    });
    if (invalid) return null;
    const line = state.doc.lineAt(from);
    from = Math.min(to, Math.max(from, lineContentStart(state, line, tree)));
    tree.iterate({
      from,
      to,
      enter(part) {
        if (part.name === "HeaderMark" && part.from > from)
          to = Math.min(to, part.from);
      },
    });
    while (to > from && /[\t ]/u.test(state.sliceDoc(to - 1, to))) to--;
  }
  const markdown = state.sliceDoc(from, to);
  return {
    from,
    to,
    markdown,
    existing: false,
    label: visibleLabel(state, from, to, tree),
    rawLabel: markdown,
    source: /^(?:https?:\/\/|mailto:)/iu.test(markdown) ? markdown : "",
    title: "",
    referenceLabel: null,
  };
}

export function createMarkdownLinkPaste(
  state: EditorState,
  text: string,
  range: SelectionRange = state.selection.main,
): TransactionSpec | null {
  if (
    state.readOnly ||
    range.empty ||
    range.to - range.from > 16_384 ||
    state.selection.ranges.length !== 1 ||
    state.doc.lineAt(range.from).number !== state.doc.lineAt(range.to).number
  )
    return null;
  const address = linkAddressFromClipboard(
    text,
    state.facet(workspaceLinkAddressCheck),
  );
  if (!address) return null;
  const target = prepareMarkdownLink(state, range);
  if (!target || target.existing || !target.label.trim()) return null;
  const { from, to } = target;
  const tree = syntaxTreeAt(state, to);
  if (protectedMathRanges(state, from, to, tree).length) return null;
  let balanced = true;
  tree.iterate({
    from,
    to,
    enter(node) {
      if (node.to <= from || node.from >= to) return false;
      if (from <= node.from && to >= node.to) return;
      if (Object.hasOwn(textStyleNodeBits, node.name)) {
        const first = node.node.firstChild;
        const last = node.node.lastChild;
        if (!first || !last || from < first.to || to > last.from)
          balanced = false;
      } else if (node.name === "Escape" || node.name === "HTMLTag")
        balanced = false;
    },
  });
  if (!balanced) return null;
  const edit = createMarkdownLinkEdit(state, target, target.label, address);
  if (!edit?.changes) return null;
  const changes = state.changes(edit.changes);
  const inserted = changes
    .apply(state.doc)
    .sliceString(from, changes.mapPos(to, 1));
  const link = markdownLanguage.parser
    .parse(inserted)
    .topNode.firstChild?.getChild("Link");
  return link?.from === 0 && link.to === inserted.length
    ? { ...edit, userEvent: "input.paste" }
    : null;
}

export function createMarkdownLinkEdit(
  state: EditorState,
  target: MarkdownLinkTarget,
  label: string,
  source: string,
  remove = false,
): TransactionSpec | null {
  if (
    state.readOnly ||
    target.to > state.doc.length ||
    state.sliceDoc(target.from, target.to) !== target.markdown ||
    ((!remove || label !== target.label) && /[\r\n]/u.test(label)) ||
    (!remove && (label.trim() === "" || validateLinkSource(source) !== null))
  )
    return null;
  const rawLabel =
    label === target.label ? target.rawLabel : escapeMarkdownLinkLabel(label);
  const unchangedSource = source.trim() === target.source;
  if (!remove && label === target.label && unchangedSource) {
    return {
      selection: EditorSelection.cursor(target.to),
      scrollIntoView: true,
      userEvent: "select.link",
    };
  }
  const destination = source
    .trim()
    .replaceAll("&", "&amp;")
    .replaceAll("\\", "\\\\")
    .replaceAll("|", "\\|");
  const url = /[\s()]/u.test(destination) ? `<${destination}>` : destination;
  const title = target.title
    ? ` "${target.title.replaceAll("&", "&amp;").replaceAll(/([\\"])/gu, "\\$1")}"`
    : "";
  const insert = remove
    ? rawLabel
    : target.referenceLabel && unchangedSource
      ? `[${rawLabel}][${target.referenceLabel}]`
      : `[${rawLabel}](${url}${title})`;
  return {
    changes: { from: target.from, to: target.to, insert },
    selection: EditorSelection.cursor(target.from + insert.length),
    scrollIntoView: true,
    annotations: isolateHistory.of("full"),
    userEvent: remove ? "input.link.remove" : "input.link.edit",
  };
}
