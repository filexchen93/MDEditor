/** Whether the native textarea caret is on its first/last visual line. */
export function isCellCaretAtVerticalEdge(
  input: HTMLTextAreaElement,
  direction: -1 | 1,
): boolean {
  if (input.selectionStart !== input.selectionEnd) return false;
  if (direction < 0 && input.selectionStart === 0) return true;
  if (direction > 0 && input.selectionEnd === input.value.length) return true;
  const document = input.ownerDocument;
  const computed = document.defaultView!.getComputedStyle(input);
  const mirror = document.createElement("div");
  for (const property of [
    "font",
    "line-height",
    "letter-spacing",
    "word-spacing",
    "text-indent",
    "text-transform",
    "direction",
    "tab-size",
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
    "word-break",
    "overflow-wrap",
  ])
    mirror.style.setProperty(property, computed.getPropertyValue(property));
  Object.assign(mirror.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    visibility: "hidden",
    pointerEvents: "none",
    boxSizing: "border-box",
    width: `${input.clientWidth}px`,
    whiteSpace: computed.whiteSpace,
  });
  const first = document.createElement("span");
  const caret = document.createElement("span");
  const last = document.createElement("span");
  for (const marker of [first, caret, last]) marker.textContent = "\u200b";
  mirror.append(
    first,
    input.value.slice(0, input.selectionStart),
    caret,
    input.value.slice(input.selectionEnd),
    last,
  );
  document.body.append(mirror);
  try {
    const top = caret.getBoundingClientRect().top;
    return direction < 0
      ? top <= first.getBoundingClientRect().top + 1
      : top >= last.getBoundingClientRect().top - 1;
  } finally {
    mirror.remove();
  }
}
