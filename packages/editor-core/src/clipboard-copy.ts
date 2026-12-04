import { EditorSelection, type EditorState } from "@codemirror/state";
import { renderSelectionClipboardFragment } from "./selection-clipboard.js";
import { selectedCodeText } from "./code-selection.js";

export type ClipboardCopyFormat = "markdown" | "html" | "plain";
export type ClipboardCopyResult =
  | { readonly status: "ready"; readonly text: string }
  | { readonly status: "empty" | "tooLarge" | "unavailable" | "composing" };
export type ClipboardCopyTarget =
  | { readonly markdown: string }
  | {
      readonly from: number;
      readonly to: number;
      readonly inlineTable?: boolean;
    };
const maximumCharacters = 2 * 1024 * 1024;

function copyText(text: string): ClipboardCopyResult {
  if (text.length > maximumCharacters) return { status: "tooLarge" };
  return text === "" ? { status: "empty" } : { status: "ready", text };
}

/** Read only: no document transaction is dispatched and no selection is replaced. */
export function prepareClipboardCopy(
  state: EditorState,
  format: ClipboardCopyFormat,
  render: (source: string) => string,
  finalizeHtml: (html: string, format: "html" | "plain") => string,
  target?: ClipboardCopyTarget | null,
  semanticMarkdown = false,
): ClipboardCopyResult {
  if (target && "markdown" in target) {
    if (target.markdown.length > maximumCharacters)
      return { status: "tooLarge" };
    if (format === "markdown") return copyText(target.markdown);
    try {
      const text = finalizeHtml(render(target.markdown), format);
      return copyText(
        format === "plain" ? text.replace(/\r?\n/gu, state.lineBreak) : text,
      );
    } catch {
      return { status: "unavailable" };
    }
  }
  const ranges =
    target && "from" in target
      ? [target]
      : state.selection.ranges.map((range) =>
          range.empty ? state.doc.lineAt(range.head) : range,
        );
  const unique = [
    ...new Map(
      ranges.map((range) => [`${range.from}:${range.to}`, range]),
    ).values(),
  ];
  const separator = state.lineBreak;
  if (
    unique.reduce(
      (size, range) => size + range.to - range.from,
      Math.max(0, unique.length - 1) * separator.length,
    ) > maximumCharacters
  )
    return { status: "tooLarge" };
  if (unique.every((range) => range.from === range.to))
    return { status: "empty" };
  if (format === "plain" && !target) {
    const code = selectedCodeText(state, maximumCharacters);
    if (code !== null) return copyText(code.replaceAll("\n", separator));
  }
  if (format === "markdown" && !semanticMarkdown) {
    const text = unique
      .map((range) => state.sliceDoc(range.from, range.to))
      .join(separator);
    return copyText(text);
  }
  try {
    const fragments: string[] = [];
    for (const range of unique) {
      if (range.from === range.to) continue;
      const fragment = renderSelectionClipboardFragment(
        state.update({
          selection: EditorSelection.single(range.from, range.to),
        }).state,
        render,
        format,
        Boolean(target && "inlineTable" in target && target.inlineTable),
      );
      if (fragment === null) return { status: "unavailable" };
      fragments.push(fragment);
    }
    const joined = fragments.join("\n");
    const text = format === "markdown" ? joined : finalizeHtml(joined, format);
    return copyText(
      format === "html" ? text : text.replace(/\r?\n/gu, separator),
    );
  } catch {
    return { status: "unavailable" };
  }
}
