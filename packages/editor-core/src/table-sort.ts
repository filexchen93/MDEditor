import type { EditorState } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { decodeImageAttribute } from "@mdeditor/markdown";

const cellMarkup = new Set([
  "EmphasisMark",
  "StrikethroughMark",
  "UnderlineMark",
  "SuperscriptTagMark",
  "SubscriptTagMark",
  "HighlightMark",
  "CodeMark",
  "LinkMark",
  "HTMLTag",
]);
const natural = new Intl.Collator("zh-CN", {
  numeric: true,
  sensitivity: "base",
});

/** Read the displayed labels for sorting while keeping the original row text. */
export function tableSortText(
  state: EditorState,
  tree: Tree,
  from: number,
  to: number,
): string {
  if (from === to) return "";
  const replacements: { from: number; to: number; text: string }[] = [];
  tree.iterate({
    from,
    to,
    enter(node) {
      if (node.from < from || node.to > to) return;
      if (node.name === "Link" || node.name === "Image") {
        const marks = node.node.getChildren("LinkMark");
        const open = marks[0];
        const close = marks.find(
          (mark) => state.doc.sliceString(mark.from, mark.to) === "]",
        );
        if (open && close) {
          replacements.push(
            { from: node.from, to: open.to, text: "" },
            { from: close.from, to: node.to, text: "" },
          );
        }
        return;
      }
      if (
        node.name === "Escape" ||
        node.name === "Entity" ||
        cellMarkup.has(node.name)
      ) {
        const raw = state.doc.sliceString(node.from, node.to);
        const text =
          node.name === "Escape"
            ? raw.slice(1)
            : node.name === "Entity"
              ? (decodeImageAttribute(raw) ?? raw)
              : node.name === "HTMLTag" && /^<br\s*\/?>$/iu.test(raw)
                ? " "
                : "";
        replacements.push({ from: node.from, to: node.to, text });
        return false;
      }
    },
  });
  let position = from;
  let result = "";
  for (const item of replacements.sort(
    (a, b) => a.from - b.from || b.to - a.to,
  )) {
    if (item.from < position) continue;
    result += state.doc.sliceString(position, item.from) + item.text;
    position = item.to;
  }
  return (result + state.doc.sliceString(position, to))
    .replace(/\\\|/gu, "|")
    .trim();
}

function decimalKey(value: string) {
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/u.test(value))
    return null;
  const [integer = "", decimal = ""] = value
    .replace(/^[+-]|,/gu, "")
    .split(".");
  const whole = integer.replace(/^0+/u, "");
  const fraction = decimal.replace(/0+$/u, "");
  return {
    whole,
    fraction,
    negative: value.startsWith("-") && Boolean(whole || fraction),
  };
}

function compareDigits(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareDecimals(
  left: NonNullable<ReturnType<typeof decimalKey>>,
  right: NonNullable<ReturnType<typeof decimalKey>>,
) {
  if (left.negative !== right.negative) return left.negative ? -1 : 1;
  const magnitude =
    left.whole.length - right.whole.length ||
    compareDigits(left.whole, right.whole) ||
    compareDigits(left.fraction, right.fraction);
  return left.negative ? -magnitude : magnitude;
}

export function tableSortOrder(
  keys: readonly string[],
  descending: boolean,
): readonly number[] {
  const direction = descending ? -1 : 1;
  return keys
    .map((text, index) => ({ text, index, decimal: decimalKey(text) }))
    .sort((left, right) => {
      if (!left.text || !right.text)
        return Number(!left.text) - Number(!right.text);
      if (left.decimal && right.decimal)
        return direction * compareDecimals(left.decimal, right.decimal);
      if (left.decimal || right.decimal)
        return Number(!left.decimal) - Number(!right.decimal);
      return direction * natural.compare(left.text, right.text);
    })
    .map(({ index }) => index);
}
