// Keep both ends visible and leave wrapping opportunities in long runs. Each
// replacement has exactly the same character count as the source space run.
export function portableSpaceRun(length: number): string {
  if (length < 2) return " ".repeat(length);
  const pairs = Math.floor((length - 1) / 2);
  return "\u00a0 ".repeat(pairs) + "\u00a0".repeat(length - pairs * 2);
}

const blockTags = new Set([
  "BLOCKQUOTE",
  "DETAILS",
  "DIV",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HR",
  "LI",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "SUMMARY",
  "TABLE",
  "TBODY",
  "TD",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);
const literal =
  "pre,code,kbd,samp,var,textarea,script,style,math,svg,.md-math,.md-math-inline,.md-math-block,.md-diagram-mermaid";
const boundary = "br,hr,img,input";
interface Segment {
  node: Text;
  from: number;
  to: number;
}
interface Edit {
  from: number;
  to: number;
  value: string;
}

/** Transform sanitized derived prose only; never the canonical Markdown. */
export function preserveConsecutiveSpaces(fragment: DocumentFragment): void {
  const edits = new Map<Text, Edit[]>();
  let segments: Segment[] = [];
  let length = 0;
  const flush = () => {
    if (length > 1) {
      const replacement = portableSpaceRun(length);
      let offset = 0;
      for (const { node, from, to } of segments) {
        const list = edits.get(node) ?? [];
        list.push({
          from,
          to,
          value: replacement.slice(offset, offset + to - from),
        });
        edits.set(node, list);
        offset += to - from;
      }
    }
    segments = [];
    length = 0;
  };
  const visit = (parent: Node) => {
    const children = Array.from(parent.childNodes);
    // Parser/raw HTML indentation between block elements is not visible prose.
    const containsBlocks = children.some(
      (child) =>
        child.nodeType === 1 && blockTags.has((child as Element).tagName),
    );
    for (const child of children) {
      if (child.nodeType === 1) {
        const element = child as Element;
        if (element.matches(literal + "," + boundary)) {
          flush();
          continue;
        }
        const block = blockTags.has(element.tagName);
        if (block) flush();
        visit(element);
        if (block) flush();
      } else if (child.nodeType === 3) {
        const node = child as Text;
        if (containsBlocks && /^\s*$/u.test(node.data)) {
          flush();
          continue;
        }
        for (const match of node.data.matchAll(/ +|[^ ]+/gu)) {
          if (match[0][0] !== " ") {
            flush();
            continue;
          }
          segments.push({
            node,
            from: match.index,
            to: match.index + match[0].length,
          });
          length += match[0].length;
        }
      }
    }
  };
  visit(fragment);
  flush();
  // Apply once per node, so paragraphs with many separate runs remain linear.
  for (const [node, list] of edits) {
    const parts: string[] = [];
    let cursor = 0;
    for (const edit of list) {
      parts.push(node.data.slice(cursor, edit.from), edit.value);
      cursor = edit.to;
    }
    parts.push(node.data.slice(cursor));
    node.data = parts.join("");
  }
}
