import { Text, type EditorState } from "@codemirror/state";

/** Replace body lines while retaining the original prefixes on unchanged rows. */
export function replaceBlockBody(
  state: EditorState,
  opening: number,
  closing: number,
  continuation: string,
  previousSource: string,
  source: string,
) {
  const first = state.doc.lineAt(opening).number + 1;
  const end = state.doc.lineAt(closing).number;
  const previous = first === end ? [] : previousSource.split("\n");
  const next = source === "" ? [] : source.split("\n");
  let start = 0;
  let suffix = 0;
  if (previous.length === end - first) {
    while (start < previous.length && previous[start] === next[start]) start++;
    while (
      suffix < previous.length - start &&
      suffix < next.length - start &&
      previous[previous.length - suffix - 1] === next[next.length - suffix - 1]
    )
      suffix++;
  }
  const rows = next
    .slice(start, next.length - suffix)
    .map((line) => continuation + line);
  return state.changes({
    from: state.doc.line(first + start).from,
    to: state.doc.line(end - suffix).from,
    insert: Text.of([...rows, ""]),
  });
}
