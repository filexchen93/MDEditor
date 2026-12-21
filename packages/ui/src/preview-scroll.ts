import type { SourceScrollAnchor } from "@mdeditor/editor-core";

export interface PreviewScrollBlock {
  readonly line: number;
  readonly endLine: number;
  readonly top: number;
  readonly height: number;
}

/**
 * Split coarse top-level preview blocks (such as long tables or nested lists)
 * into strictly monotonic sub-block segments using measured row and list-item
 * anchors so bidirectional scroll sync avoids linear-drift inside tall blocks.
 */
export function refinePreviewScrollBlocks(
  blocks: readonly PreviewScrollBlock[],
  subBlocks: readonly PreviewScrollBlock[],
): PreviewScrollBlock[] {
  if (blocks.length === 0 || subBlocks.length === 0) return [...blocks];

  const validSubs = subBlocks.filter(
    (sub) =>
      Number.isInteger(sub.line) &&
      Number.isInteger(sub.endLine) &&
      sub.line >= 1 &&
      sub.endLine > sub.line &&
      Number.isFinite(sub.top) &&
      Number.isFinite(sub.height) &&
      sub.height > 0,
  );
  if (validSubs.length === 0) return [...blocks];

  const refined: PreviewScrollBlock[] = [];
  for (const block of blocks) {
    const blockBottom = block.top + block.height;
    const candidates = validSubs.filter(
      (sub) =>
        sub.line >= block.line &&
        sub.line < block.endLine &&
        sub.top >= block.top - 1 &&
        sub.top <= blockBottom + 1,
    );
    if (candidates.length === 0) {
      refined.push(block);
      continue;
    }

    // Keep the narrowest sub-anchor when multiple elements begin on the same line
    // (for example, nested list markers `- - item` on one line).
    const byLine = new Map<number, PreviewScrollBlock>();
    for (const candidate of candidates) {
      const clampedEnd = Math.min(block.endLine, candidate.endLine);
      const clampedTop = Math.max(
        block.top,
        Math.min(blockBottom, candidate.top),
      );
      const clampedHeight = Math.max(
        1,
        Math.min(candidate.height, Math.max(1, blockBottom - clampedTop)),
      );
      const normalized: PreviewScrollBlock = {
        line: candidate.line,
        endLine: Math.max(candidate.line + 1, clampedEnd),
        top: clampedTop,
        height: clampedHeight,
      };
      const existing = byLine.get(normalized.line);
      if (
        existing === undefined ||
        normalized.endLine - normalized.line < existing.endLine - existing.line
      ) {
        byLine.set(normalized.line, normalized);
      }
    }

    const sorted = [...byLine.values()].sort(
      (left, right) => left.line - right.line,
    );
    const monotonic: PreviewScrollBlock[] = [];
    for (const anchor of sorted) {
      const previous = monotonic.at(-1);
      if (previous !== undefined && anchor.top < previous.top - 1) continue;
      monotonic.push(
        previous !== undefined && anchor.top < previous.top
          ? { ...anchor, top: previous.top }
          : anchor,
      );
    }
    if (monotonic.length === 0) {
      refined.push(block);
      continue;
    }

    const first = monotonic[0]!;
    if (first.line > block.line) {
      const leadHeight = first.top - block.top;
      if (leadHeight > 1) {
        refined.push({
          line: block.line,
          endLine: first.line,
          top: block.top,
          height: leadHeight,
        });
      }
    }

    for (let index = 0; index < monotonic.length; index += 1) {
      const current = monotonic[index]!;
      const next = monotonic[index + 1];
      if (next !== undefined) {
        const currentBottom = Math.min(next.top, current.top + current.height);
        const gapHeight = next.top - currentBottom;
        if (next.line > current.endLine && gapHeight > 1) {
          refined.push({
            line: current.line,
            endLine: current.endLine,
            top: current.top,
            height: Math.max(1, currentBottom - current.top),
          });
          refined.push({
            line: current.endLine,
            endLine: next.line,
            top: currentBottom,
            height: gapHeight,
          });
        } else {
          refined.push({
            line: current.line,
            endLine: next.line,
            top: current.top,
            height: Math.max(1, next.top - current.top),
          });
        }
      } else {
        const currentBottom = Math.min(
          blockBottom,
          current.top + current.height,
        );
        const tailHeight = blockBottom - currentBottom;
        if (current.endLine < block.endLine && tailHeight > 1) {
          refined.push({
            line: current.line,
            endLine: current.endLine,
            top: current.top,
            height: Math.max(1, currentBottom - current.top),
          });
          refined.push({
            line: current.endLine,
            endLine: block.endLine,
            top: currentBottom,
            height: tailHeight,
          });
        } else {
          refined.push({
            line: current.line,
            endLine: block.endLine,
            top: current.top,
            height: Math.max(1, blockBottom - current.top),
          });
        }
      }
    }
  }
  return refined;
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
