import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { createBlockBoundaryNavigation } from "./block-editing.js";

interface TextIndex {
  readonly text: string;
  readonly positions: readonly number[];
  readonly ends: readonly number[];
}

/** A derived character map; it never becomes document state. */
export function previewTextIndex(
  state: EditorState,
  from: number,
  to: number,
  decodeEntity: (entity: string) => string,
  atomicEscapes = false,
): TextIndex {
  const source = state.doc.sliceString(from, to);
  const omitted = new Uint8Array(source.length);
  const code = new Uint8Array(source.length);
  const autolink = new Uint8Array(source.length);
  const tree = ensureSyntaxTree(state, to, 25);
  if (!tree) return { text: "", positions: [], ends: [] };
  const autolinkStarts = new Set<number>();
  tree.iterate({
    from,
    to,
    enter(node) {
      const start = Math.max(from, node.from) - from;
      const end = Math.min(to, node.to) - from;
      if (node.name === "Autolink") {
        autolinkStarts.add(node.from - from);
        autolink.fill(1, start, end);
      }
      const destination =
        node.name === "URL" &&
        ["Link", "Image"].includes(node.node.parent?.name ?? "");
      if (/(?:Mark|LinkTitle)$/u.test(node.name) || destination)
        omitted.fill(1, start, end);
      if (["InlineCode", "FencedCode", "CodeBlock"].includes(node.name))
        code.fill(1, start, end);
    },
  });
  // HTML block contents do not have inline Lezer nodes. Tags and attributes
  // must not be mistaken for visible text (especially repeated link labels).
  for (const match of source.matchAll(
    /<!--[\s\S]*?-->|<\/?[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/giu,
  )) {
    if (!code[match.index] && !autolinkStarts.has(match.index))
      omitted.fill(1, match.index, match.index + match[0].length);
  }
  let text = "";
  const positions: number[] = [];
  const ends: number[] = [];
  const append = (value: string, position: number, end?: number) => {
    for (const character of value) {
      if (/\s/u.test(character)) {
        if (text.endsWith(" ")) continue;
        text += " ";
        positions.push(position);
        ends.push(end ?? position + character.length);
      } else {
        text += character;
        for (let unit = 0; unit < character.length; unit++) {
          positions.push(end === undefined ? position + unit : position);
          ends.push(end ?? position + unit + 1);
        }
      }
    }
  };
  for (let index = 0; index < source.length; index++) {
    if (omitted[index]) continue;
    if (
      !code[index] &&
      !autolink[index] &&
      source[index] === "\\" &&
      /[!-/:-@[-`{-~]/u.test(source[index + 1] ?? "")
    ) {
      append(
        source[index + 1]!,
        from + index + (atomicEscapes ? 0 : 1),
        atomicEscapes ? from + index + 2 : undefined,
      );
      index++;
      continue;
    }
    if (!code[index] && source[index] === "&") {
      const entity = /^&(?:#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]+);/iu.exec(
        source.slice(index),
      );
      if (entity) {
        const decoded = decodeEntity(entity[0]);
        if (decoded !== entity[0]) {
          append(decoded, from + index, from + index + entity[0].length);
          index += entity[0].length - 1;
          continue;
        }
      }
    }
    append(source[index]!, from + index);
  }
  positions.push(to);
  return { text, positions, ends };
}

function normalizedText(value: string): TextIndex {
  let text = "";
  const positions: number[] = [];
  const ends: number[] = [];
  for (let index = 0; index < value.length; index++) {
    const character = /\s/u.test(value[index]!) ? " " : value[index]!;
    if (character === " " && text.endsWith(" ")) continue;
    text += character;
    positions.push(index);
    ends.push(index + 1);
  }
  positions.push(value.length);
  return { text, positions, ends };
}

function caretAtPoint(element: HTMLElement, event: MouseEvent) {
  const document = element.ownerDocument;
  const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (caret?.offsetNode.nodeType === 3 && element.contains(caret.offsetNode))
    return { node: caret.offsetNode, offset: caret.offset };
  // Inert HTML descendants and older WebView2 versions may not return a
  // native caret. Hit-test rendered graphemes without enabling their links.
  const walker = document.createTreeWalker(element, 4);
  const range = document.createRange();
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let count = 0;
  while (walker.nextNode() && count++ < 2000) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    if (
      !parent ||
      parent.closest("button, svg, math, [role='status'], .md-alert-title")
    )
      continue;
    range.selectNodeContents(node);
    if (
      ![...range.getClientRects()].some(
        (rect) =>
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom &&
          event.clientX >= rect.left - 2 &&
          event.clientX <= rect.right + 2,
      )
    )
      continue;
    const value = node.textContent ?? "";
    if (value.length > 10000) continue;
    for (const segment of segmenter.segment(value)) {
      range.setStart(node, segment.index);
      range.setEnd(node, segment.index + segment.segment.length);
      const rect = range.getBoundingClientRect();
      if (
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom &&
        event.clientX <= rect.right + 1
      )
        return {
          node,
          offset:
            segment.index +
            (event.clientX > (rect.left + rect.right) / 2
              ? segment.segment.length
              : 0),
        };
    }
  }
  return null;
}

export function sourceAtPoint(
  element: HTMLElement,
  view: EditorView,
  from: number,
  to: number,
  event: MouseEvent,
  options: { textHitOnly?: boolean; atomicEscapes?: boolean } = {},
): number | null {
  if (to - from > 100000) return null;
  const caret = caretAtPoint(element, event);
  if (!caret) return null;
  if (options.textHitOnly) {
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(caret.node);
    if (
      ![...range.getClientRects()].some(
        (rect) =>
          event.clientX >= rect.left - 1 &&
          event.clientX <= rect.right + 1 &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom,
      )
    )
      return null;
  }
  const decoder = element.ownerDocument.createElement("textarea");
  const index = previewTextIndex(
    view.state,
    from,
    to,
    (entity) => {
      decoder.innerHTML = entity;
      return decoder.value;
    },
    options.atomicEscapes,
  );
  const walker = element.ownerDocument.createTreeWalker(element, 4);
  let cursor = 0;
  let count = 0;
  while (walker.nextNode() && count++ < 2000) {
    const node = walker.currentNode;
    if (
      node.parentElement?.closest(
        "button, svg, math, [role='status'], .md-alert-title",
      )
    )
      continue;
    const value = normalizedText(node.textContent ?? "");
    if (!value.text.trim()) continue;
    const found = index.text.indexOf(value.text, cursor);
    if (found < 0) {
      if (node === caret.node) return null;
      continue;
    }
    if (node === caret.node) {
      let offset = 0;
      while (
        offset < value.positions.length - 1 &&
        value.positions[offset]! < caret.offset
      )
        offset++;
      // At a text-node end, use the source character's end rather than the
      // next node's position, which may lie beyond closing Markdown markers.
      if (offset === value.text.length && offset > 0)
        return Math.min(to, index.ends[found + offset - 1]!);
      return index.positions[found + offset] ?? null;
    }
    cursor = found + value.text.length;
  }
  return null;
}

export function installSourceActivation(
  element: HTMLElement,
  view: EditorView,
  from: number,
  to: number,
  label: string,
  fallback = Math.min(from + 1, to),
  mapText = true,
  navigate?: () => boolean,
) {
  const activate = (event: Event) => {
    if (
      !view.composing &&
      (event instanceof MouseEvent || event instanceof KeyboardEvent) &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      navigate?.()
    ) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const position =
      mapText && event instanceof MouseEvent
        ? sourceAtPoint(element, view, from, to, event)
        : null;
    event.preventDefault();
    event.stopPropagation();
    view.dispatch({
      selection: { anchor: Math.max(from, Math.min(position ?? fallback, to)) },
      scrollIntoView: true,
      userEvent: "select.preview-source",
    });
    view.focus();
  };
  element.tabIndex = 0;
  element.setAttribute("role", "button");
  element.setAttribute("aria-label", label);
  element.setAttribute(
    "aria-description",
    "Enter 或空格编辑源码；块预览可用上下方向键进入相邻段落。",
  );
  element.title = label;
  element.addEventListener("click", activate);
  element.addEventListener("keydown", (event) => {
    if (view.composing || event.isComposing || event.keyCode === 229) return;
    if (
      event.target === element &&
      element.dataset.mdSourceInline === undefined &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      ["ArrowUp", "ArrowDown"].includes(event.key)
    ) {
      const transaction = createBlockBoundaryNavigation(
        view.state,
        from,
        to,
        event.key === "ArrowUp" ? -1 : 1,
      );
      if (transaction) {
        event.preventDefault();
        event.stopPropagation();
        view.dispatch(transaction);
        view.focus();
      }
      return;
    }
    if (
      event.target === element &&
      (event.key === "Enter" || event.key === " ")
    )
      activate(event);
  });
}
