import type { SourceScrollAnchor } from "@mdeditor/editor-core";

export interface PreviewScrollBlock {
  readonly line: number;
  readonly endLine: number;
  readonly top: number;
  readonly height: number;
}

export function previewTopForAnchor(
  blocks: readonly PreviewScrollBlock[],
  anchor: SourceScrollAnchor,
  maximumTop?: number,
): number {
  if (anchor.edge === "end" && maximumTop !== undefined)
    return Math.max(0, maximumTop);
  if (
    anchor.edge === "start" ||
    (anchor.line <= (blocks[0]?.line ?? 1) && anchor.fraction === 0)
  )
    return 0;
  let block = blocks[0];
  for (const candidate of blocks) {
    if (candidate.line > anchor.line) break;
    block = candidate;
  }
  if (block === undefined) return 0;
  const fraction = Math.max(
    0,
    Math.min(
      1,
      anchor.line === block.line && anchor.endLine === block.endLine
        ? anchor.fraction
        : (anchor.line -
            block.line +
            anchor.fraction *
              Math.max(1, (anchor.endLine ?? anchor.line + 1) - anchor.line)) /
            Math.max(1, block.endLine - block.line),
    ),
  );
  return block.top + block.height * fraction;
}

export function previewAnchorForTop(
  blocks: readonly PreviewScrollBlock[],
  top: number,
  maximumTop?: number,
): SourceScrollAnchor {
  if (top <= 1) return { line: 1, fraction: 0, edge: "start" };
  let block = blocks[0];
  for (const candidate of blocks) {
    // Scroll offsets can round a fractional block boundary to a device pixel.
    if (candidate.top > top + 1) break;
    block = candidate;
  }
  if (block === undefined) return { line: 1, fraction: 0 };
  const fraction = Math.max(
    0,
    Math.min(0.999, (top - block.top) / Math.max(1, block.height)),
  );
  const anchor: SourceScrollAnchor =
    block.endLine > block.line + 1
      ? { line: block.line, endLine: block.endLine, fraction }
      : { line: block.line, fraction };
  return maximumTop !== undefined && maximumTop > 1 && top >= maximumTop - 1
    ? { ...anchor, edge: "end" }
    : anchor;
}
