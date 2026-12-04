import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
} from "@codemirror/state";

export function insertStandaloneBlock(
  state: EditorState,
  range: SelectionRange,
  block: string,
  selectionOffset: number,
  selectionLength = 0,
) {
  const position = range.to;
  let newlinesBefore = 0;
  for (let cursor = position - 1; cursor >= 0 && newlinesBefore < 2; cursor--) {
    if (state.doc.sliceString(cursor, cursor + 1) !== "\n") break;
    newlinesBefore++;
  }
  let newlinesAfter = 0;
  for (
    let cursor = position;
    cursor < state.doc.length && newlinesAfter < 2;
    cursor++
  ) {
    if (state.doc.sliceString(cursor, cursor + 1) !== "\n") break;
    newlinesAfter++;
  }
  const prefixCount = position === 0 ? 0 : Math.max(0, 2 - newlinesBefore);
  const suffixCount =
    position === state.doc.length ? 0 : Math.max(0, 2 - newlinesAfter);
  const prefix = state.lineBreak.repeat(prefixCount);
  const suffix = state.lineBreak.repeat(suffixCount);
  const serializedBlock = block.replaceAll("\n", state.lineBreak);
  const insert = `${prefix}${serializedBlock}${suffix}`;
  const selectionFrom = position + prefixCount + selectionOffset;
  return {
    changes: { from: position, insert },
    range: EditorSelection.range(
      selectionFrom,
      selectionFrom + selectionLength,
    ),
  };
}
