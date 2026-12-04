/** Reveal the heading inside the outline without scrolling the editor. */
export function focusOutlineHeading(heading: HTMLElement) {
  const panel = heading.closest<HTMLElement>(".outline-panel");
  if (!panel) return;
  const rect = heading.getBoundingClientRect();
  const bounds = panel.getBoundingClientRect();
  const top =
    panel.querySelector(".outline-controls")?.getBoundingClientRect().bottom ??
    bounds.top;
  if (rect.bottom > bounds.bottom)
    panel.scrollTop += rect.bottom - bounds.bottom;
  else if (rect.top < top) panel.scrollTop -= top - rect.top;
  heading.focus({ preventScroll: true });
}
