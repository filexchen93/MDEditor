import type { PreviewScrollBlock } from "./preview-scroll.js";

/** Keep a source-led edited table line inside the preview's smaller viewport. */
export function previewTopForVisibleTableLine(
  blocks: readonly PreviewScrollBlock[],
  top: number,
  line: number | null,
  viewportHeight: number,
  maximumTop: number,
  row?: { readonly top: number; readonly height: number } | null,
): number {
  if (line === null || viewportHeight <= 0) return top;
  const measured =
    row !== null &&
    row !== undefined &&
    Number.isFinite(row.top) &&
    Number.isFinite(row.height) &&
    row.height > 0
      ? row
      : null;
  const block = blocks.find((item) => line >= item.line && line < item.endLine);
  if (measured === null && block === undefined) return top;
  const height =
    measured?.height ??
    block!.height / Math.max(1, block!.endLine - block!.line);
  const margin = 8;
  const from = measured?.top ?? block!.top + (line - block!.line) * height;
  const to = from + height;
  // Oversized rows cannot fit in full. Keep an intersecting portion, or reveal
  // the nearer edge; unmapped oversized block estimates keep their old anchor.
  if (height > viewportHeight - margin * 2) {
    if (measured === null) return top;
    const target =
      from > top + viewportHeight - margin
        ? from - margin
        : to < top + margin
          ? to + margin - viewportHeight
          : top;
    return Math.max(0, Math.min(Math.max(0, maximumTop), target));
  }
  const target =
    from < top + margin
      ? from - margin
      : to > top + viewportHeight - margin
        ? to + margin - viewportHeight
        : top;
  return Math.max(0, Math.min(Math.max(0, maximumTop), target));
}
