import type { EditorState } from "@codemirror/state";
import type { syntaxTree } from "@codemirror/language";
import { collectContainerLines } from "./container-presentation.js";

/** A local source projection with offsets back to canonical Markdown. */
export function readContainerSource(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  from: number,
  to: number,
  owner?: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>,
) {
  const prefixes = new Map(
    collectContainerLines(state, tree, from, to, owner).map((line) => [
      line.from,
      line.prefixTo,
    ]),
  );
  const rows: { from: number; to: number; text: string; offset: number }[] = [];
  let offset = 0;
  for (
    let number = state.doc.lineAt(from).number;
    number <= state.doc.lineAt(to).number;
    number++
  ) {
    const line = state.doc.line(number),
      body = Math.max(from, prefixes.get(line.from) ?? line.from),
      end = Math.min(to, line.to);
    const text = state.doc.sliceString(body, end);
    rows.push({ from: body, to: end, text, offset });
    offset += text.length + 1;
  }
  return {
    source: rows.map((row) => row.text).join("\n"),
    rows,
    prefixes,
    position(at: number) {
      let low = 0;
      let high = rows.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        const row = rows[middle]!;
        if (row.offset + row.text.length < at) low = middle + 1;
        else high = middle;
      }
      const row = rows[low];
      if (row) return row.from + Math.max(0, at - row.offset);
      return to;
    },
  };
}

/** Project verified continuation prefixes without allocating a row per line.
 * Irregular indentation keeps the exact general projection above. */
export function readFastContainerSource(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  from: number,
  to: number,
  owner: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>,
) {
  const firstLine = state.doc.lineAt(from);
  const first = readContainerSource(
    state,
    tree,
    from,
    Math.min(to, firstLine.to),
    owner,
  );
  const bodyFrom = first.rows[0]?.from ?? from;
  const raw = state.doc.sliceString(bodyFrom, to);
  const prefixes: string[] = [];
  let detector = /\n(?=[ \t>])/gu;
  for (let match; (match = detector.exec(raw));) {
    const line = state.doc.lineAt(bodyFrom + match.index + 1);
    const row = readContainerSource(
      state,
      tree,
      line.from,
      Math.min(line.to, to),
      owner,
    ).rows[0];
    const prefix = state.doc.sliceString(line.from, row?.from ?? line.from);
    if (
      !prefix ||
      !/^[ \t>]+$/u.test(prefix) ||
      prefixes.includes(prefix) ||
      prefixes.length === 8
    )
      return null;
    prefixes.push(prefix);
    prefixes.sort((a, b) => b.length - a.length);
    // A shorter prefix cannot validate a longer run: the extra space may be
    // optional quote padding, or it may belong to the paragraph itself.
    detector = new RegExp(
      `\\n(?!(?:${prefixes.join("|")})(?![ \\t>]))(?=[ \\t>])`,
      "gu",
    );
  }
  if (prefixes.length === 0)
    return {
      source: raw,
      position: (at: number) => Math.min(to, bodyFrom + Math.max(0, at)),
    };
  const source = raw.replace(
    new RegExp(`\\n(?:${prefixes.join("|")})`, "gu"),
    "\n",
  );
  const maximumPrefix = prefixes[0]!.length;
  let scanned = 0;
  let lineNumber = firstLine.number;
  let previous = 0;
  return {
    source,
    position(at: number) {
      if (at < previous) {
        scanned = 0;
        lineNumber = firstLine.number;
      }
      previous = at;
      for (
        let newline;
        (newline = source.indexOf("\n", scanned)) >= 0 && newline < at;
      ) {
        scanned = newline + 1;
        lineNumber++;
      }
      const line = state.doc.line(lineNumber);
      const beginning = state.doc.sliceString(
        line.from,
        Math.min(line.to, line.from + maximumPrefix),
      );
      const prefixLength =
        lineNumber === firstLine.number
          ? 0
          : (prefixes.find((prefix) => beginning.startsWith(prefix))?.length ??
            0);
      const start =
        lineNumber === firstLine.number ? bodyFrom : line.from + prefixLength;
      return Math.min(to, start + Math.max(0, at - scanned));
    },
  };
}
