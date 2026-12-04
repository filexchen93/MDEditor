import type { ParsedCell, TableAlignment } from "./table.js";

export interface AuthoredTableRow {
  readonly source: string;
  readonly cells: readonly ParsedCell[];
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const wide =
  /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}\p{Regional_Indicator}\u3000-\u303f\uff01-\uff60\uffe0-\uffe6]|\u20e3/u;
// Avoid adding an unusually long cell's entire width to every other row.
const maximumColumnWidth = 64;

function displayWidth(text: string, start: number, tabSize: number): number {
  if (/^[\x20-\x7e]*$/u.test(text)) return text.length;
  let column = start;
  for (const { segment } of graphemes.segment(text)) {
    if (segment === "\t") column += tabSize - (column % tabSize);
    else if (!/^[\p{M}\p{Cf}]+$/u.test(segment))
      column += wide.test(segment) ? 2 : 1;
  }
  return column - start;
}

function displayDelimiter(alignment: TableAlignment, width: number): string {
  const start = alignment === "left" || alignment === "center" ? ":" : "";
  const end = alignment === "right" || alignment === "center" ? ":" : "";
  return (
    start + "-".repeat(Math.max(3, width - start.length - end.length)) + end
  );
}

/** Align the authored columns without expanding short rows or clipping cells. */
export function formatTableSourceRows(
  rows: readonly AuthoredTableRow[],
  alignments: readonly TableAlignment[],
  tabSize: number,
): string[] {
  const columns: string[][] = alignments.map(() => []);
  rows.forEach((row, index) => {
    if (index === 1) return;
    row.cells.forEach(({ text }, column) =>
      (columns[column] ??= []).push(text),
    );
  });
  let start = 2;
  const widths = columns.map((values, index) => {
    const alignment = alignments[index] ?? "default";
    let width = displayDelimiter(alignment, 0).length;
    for (const text of values) {
      width = Math.min(
        maximumColumnWidth,
        Math.max(width, displayWidth(text, start, tabSize)),
      );
      if (width === maximumColumnWidth) break;
    }
    start += width + 3;
    return width;
  });

  return rows.map(({ source, cells }, row) => {
    if (!cells.length) return source;
    let column = 2;
    const content = cells.map(({ text }, index) => {
      const width = widths[index]!;
      const value =
        row === 1 ? displayDelimiter(alignments[index]!, width) : text;
      const occupied = displayWidth(value, column, tabSize);
      const padding = Math.max(0, width - occupied);
      column += occupied + padding + 3;
      return value + " ".repeat(padding);
    });
    return "| " + content.join(" | ") + " |";
  });
}
