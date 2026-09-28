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
): number {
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
      (anchor.line - block.line + anchor.fraction) /
        Math.max(1, block.endLine - block.line),
    ),
  );
  return block.top + block.height * fraction;
}

export function previewAnchorForTop(
  blocks: readonly PreviewScrollBlock[],
  top: number,
): SourceScrollAnchor {
  let block = blocks[0];
  for (const candidate of blocks) {
    if (candidate.top > top) break;
    block = candidate;
  }
  if (block === undefined) return { line: 1, fraction: 0 };
  const progress =
    Math.max(
      0,
      Math.min(0.999, (top - block.top) / Math.max(1, block.height)),
    ) * Math.max(1, block.endLine - block.line);
  return { line: block.line + Math.floor(progress), fraction: progress % 1 };
}
