// A single multi-megabyte text node can overflow Chromium's inline layout
// coordinates even with overflow-wrap:anywhere. Comment boundaries retain the
// exact text and wrapping opportunities while bounding each layout item.
export const maximumUnchunkedHtmlText = 1024 * 1024;
const chunkLength = 64 * 1024;

export function htmlTextChunks(text: string): readonly string[] | null {
  if (text.length <= maximumUnchunkedHtmlText) return null;
  const chunks: string[] = [];
  for (let from = 0; from < text.length;) {
    let to = Math.min(text.length, from + chunkLength);
    const previous = text.charCodeAt(to - 1);
    const next = text.charCodeAt(to);
    if (
      (previous >= 0xd800 &&
        previous <= 0xdbff &&
        next >= 0xdc00 &&
        next <= 0xdfff) ||
      (previous === 13 && next === 10)
    )
      to--;
    chunks.push(text.slice(from, to));
    from = to;
  }
  return chunks;
}

/** Only modifies derived, sanitized HTML; comments add no visible characters. */
export function chunkLongHtmlText(fragment: DocumentFragment): void {
  const doc = fragment.ownerDocument;
  const walker = doc.createTreeWalker(fragment, 4 /* SHOW_TEXT */);
  const largeNodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.length > maximumUnchunkedHtmlText) largeNodes.push(node);
  }
  for (const node of largeNodes) {
    const parent = node.parentElement;
    if (
      parent !== null &&
      (parent.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
        parent.closest("script,style,textarea,title,math,svg") !== null)
    )
      continue;
    const chunks = htmlTextChunks(node.data)!;
    const replacement = doc.createDocumentFragment();
    for (const [index, text] of chunks.entries()) {
      if (index > 0) replacement.append(doc.createComment(""));
      replacement.append(doc.createTextNode(text));
    }
    node.replaceWith(replacement);
  }
}
