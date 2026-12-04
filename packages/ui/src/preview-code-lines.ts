export const previewCodeWrappingCss = `
@media screen {
  body[data-md-wrap-preview-code] pre:has(> code[data-md-code-text]) {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  body[data-md-wrap-preview-code] pre[data-md-code-gutter] > code {
    flex: 1 1 auto;
    min-width: 0;
  }
  body[data-md-wrap-preview-code] pre[data-md-wrapped-code-gutter]::before {
    content: attr(data-md-wrapped-code-gutter) / "";
  }
}
`;

const codeLineCss = `
pre[data-md-code-gutter] {
  display: flex;
  align-items: start;
  gap: .75em;
}
pre[data-md-code-gutter] > code { display: block; flex: none; font: inherit; }
pre[data-md-code-gutter]::before {
  content: attr(data-md-code-gutter) / "";
  flex: none;
  font: inherit;
  white-space: pre;
  text-align: end;
  opacity: .72;
  border-inline-end: 1px solid currentColor;
  padding-inline-end: .55em;
  user-select: none;
  pointer-events: none;
}
@media print {
  pre[data-md-code-gutter] { display: block; }
  pre[data-md-code-gutter]::before { content: none; }
}
`;

function measureWrappedGutter(code: HTMLElement, count: number): string | null {
  const doc = code.ownerDocument;
  const view = doc.defaultView;
  if (!view || count < 2) return null;
  const lineHeight = Number.parseFloat(view.getComputedStyle(code).lineHeight);
  if (
    !(lineHeight > 0) ||
    code.getBoundingClientRect().height <= lineHeight * count + 1
  )
    return null;

  // The syntax highlighter can split each source line across text nodes.
  const walker = doc.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  const numbers: string[] = [];
  let firstTop: number | undefined;
  let previousRow = -1;
  let atLineStart = true;
  let number = 1;
  for (
    let node = walker.nextNode();
    node && number <= count;
    node = walker.nextNode()
  ) {
    const text = node.textContent ?? "";
    for (let offset = 0; offset < text.length && number <= count;) {
      if (atLineStart) {
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
        const rect = range.getBoundingClientRect();
        if (rect.height) firstTop ??= rect.top - (number - 1) * lineHeight;
        const row =
          firstTop === undefined || !rect.height
            ? previousRow + 1
            : Math.max(
                previousRow + 1,
                Math.round((rect.top - firstTop) / lineHeight),
              );
        if (number > 1) numbers.push("\n".repeat(row - previousRow));
        numbers.push(String(number++));
        previousRow = row;
      }
      const newline = text.indexOf("\n", offset);
      atLineStart = newline !== -1;
      if (!atLineStart) break;
      offset = newline + 1;
    }
  }
  for (; number <= count; number++) numbers.push("\n", String(number));
  return numbers.join("");
}

/** Attach a visual gutter to rendered Markdown code while leaving code nodes intact. */
export function installPreviewCodeLineNumbers(doc: Document): () => void {
  const numbered = new Map<
    Element,
    { code: HTMLElement; pre: HTMLElement; count: number }
  >();
  for (const code of doc.querySelectorAll<HTMLElement>(
    "pre > code[data-md-code-text]",
  )) {
    const pre = code.parentElement!;
    const text = code.dataset.mdCodeText;
    if (!text || pre.childNodes.length !== 1) continue;
    const count = text.split("\n").length;
    pre.dataset.mdCodeGutter = Array.from(
      { length: count },
      (_, index) => index + 1,
    ).join("\n");
    numbered.set(code, { code, pre, count });
  }
  if (numbered.size === 0) return () => {};
  const style = doc.createElement("style");
  style.textContent = codeLineCss;
  doc.head.append(style);
  const resize = new ResizeObserver((entries) => {
    if (!doc.body?.hasAttribute("data-md-wrap-preview-code")) return;
    const updates = [];
    for (const entry of entries) {
      const item = numbered.get(entry.target);
      if (item)
        updates.push({
          pre: item.pre,
          value: measureWrappedGutter(item.code, item.count),
        });
    }
    for (const { pre, value } of updates) {
      if (value === null) delete pre.dataset.mdWrappedCodeGutter;
      else pre.dataset.mdWrappedCodeGutter = value;
    }
  });
  for (const code of numbered.keys()) resize.observe(code);
  return () => {
    resize.disconnect();
    style.remove();
    for (const { pre } of numbered.values()) {
      delete pre.dataset.mdCodeGutter;
      delete pre.dataset.mdWrappedCodeGutter;
    }
  };
}
