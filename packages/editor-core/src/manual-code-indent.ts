import {
  ensureSyntaxTree,
  getIndentUnit,
  indentString,
  indentUnit,
  syntaxTreeAvailable,
} from "@codemirror/language";
import { isolateHistory } from "@codemirror/commands";
import {
  countColumn,
  findColumn,
  type ChangeSpec,
  type EditorState,
  type Line,
  type TransactionSpec,
} from "@codemirror/state";
import { codeBlockAt, codeBlockNode } from "./code-copy.js";
import { collectContainerLines } from "./container-presentation.js";
import { containerBreakText } from "./container-prefix.js";
import { indentedCodePrefixEnd } from "./literal-block.js";
import { syntaxTreeAt } from "./syntax-context.js";
import { codeIndentWidthPreference } from "./code-indent-preference.js";

const maximumFeedbackLines = 512;

function trimIndentation(leading: string, columns: number, tabSize: number) {
  let end = findColumn(leading, columns, tabSize);
  let actual = countColumn(leading, tabSize, end);
  if (actual > columns) actual = countColumn(leading, tabSize, --end);
  return leading.slice(0, end) + " ".repeat(columns - actual);
}

function codeLineIndentation(
  state: EditorState,
  line: Line,
  outer: number,
  fencePadding: number | null,
) {
  if (fencePadding === null)
    return {
      body: indentedCodePrefixEnd(state, line, outer),
      overflow: 0,
      retained: "",
      missing: "",
    };
  let at = outer - line.from;
  let columns = 0;
  let before = 0;
  while (columns < fencePadding) {
    const space = line.text[at];
    if (space !== " " && space !== "\t") break;
    before = columns;
    columns += space === "\t" ? 4 - (columns % 4) : 1;
    at++;
  }
  const overflow = Math.max(0, columns - fencePadding);
  return {
    body: line.from + at,
    overflow,
    retained: overflow ? " ".repeat(fencePadding - before) : "",
    missing: " ".repeat(Math.max(0, fencePadding - columns)),
  };
}

function selectedCodeLines(
  state: EditorState,
  tree: ReturnType<typeof syntaxTreeAt>,
  first: Line,
  last: Line,
) {
  const { doc } = state;
  const target = codeBlockAt(state, last.to, "partial");
  if (!target) return null;
  const node = codeBlockNode(tree, target);
  if (!node) return false;
  const opening = doc.lineAt(target.from);
  if (first.number < opening.number) return null;

  const lastChild = node.lastChild;
  const closing =
    target.fenced &&
    lastChild?.name === "CodeMark" &&
    lastChild.from > target.from
      ? doc.lineAt(lastChild.from)
      : null;
  const start = Math.max(
    first.number,
    opening.number + (target.fenced ? 1 : 0),
  );
  const end = Math.min(last.number, closing ? closing.number - 1 : last.number);
  if (start > end) return false;

  const geometry = (from: number, to: number) =>
    collectContainerLines(state, tree, from, to, node);
  const openingPrefix = target.fenced
    ? (geometry(opening.from, opening.to)[0]?.prefixTo ?? opening.from)
    : target.from;
  const padding = state.sliceDoc(openingPrefix, target.from);
  if (!/^ {0,3}$/u.test(padding)) return false;
  return {
    target,
    node,
    closing,
    opening,
    start,
    end,
    prefixesThrough: (lastLine: number) =>
      new Map(
        geometry(doc.line(start).from, doc.line(lastLine).to).map((line) => [
          line.from,
          line.prefixTo,
        ]),
      ),
    fencePadding: target.fenced ? padding.length : null,
  };
}

function selectedLines(state: EditorState) {
  const range = state.selection.main;
  return {
    first: state.doc.lineAt(range.from),
    last: state.doc.lineAt(range.empty ? range.to : range.to - 1),
  };
}

/** Toolbar feedback only uses completed parse work. */
export function getManualCodeIndentationAvailability(
  state: EditorState,
): { readonly outdent?: boolean } | undefined {
  if (state.selection.ranges.length !== 1) return undefined;
  const { first, last } = selectedLines(state);
  const upto = Math.min(state.doc.length, last.to + 1);
  if (!syntaxTreeAvailable(state, upto)) return undefined;
  const block = selectedCodeLines(
    state,
    syntaxTreeAt(state, upto),
    first,
    last,
  );
  if (!block) return undefined;
  const checkedThrough = Math.min(
    block.end,
    block.start + maximumFeedbackLines - 1,
  );
  const prefixes = block.prefixesThrough(checkedThrough);
  for (let number = block.start; number <= checkedThrough; number++) {
    const line = state.doc.line(number);
    const outer = prefixes.get(line.from) ?? line.from;
    const { body, overflow } = codeLineIndentation(
      state,
      line,
      outer,
      block.fencePadding,
    );
    if (overflow || /[ \t]/u.test(line.text[body - line.from] ?? ""))
      return { outdent: true };
  }
  // Later selected rows can still have indentation to remove.
  return checkedThrough === block.end ? { outdent: false } : {};
}

/** Null leaves the normal Markdown bindings in charge. An empty plan keeps code delimiters intact. */
export function prepareManualCodeIndentation(
  state: EditorState,
  direction: "indent" | "outdent",
  mode: "tab" | "line" = "tab",
): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.length !== 1) return null;
  const {
    doc,
    selection: { main: range },
  } = state;
  const { first, last } = selectedLines(state);
  // Never fall through to line indentation while code ownership is pending.
  const tree = ensureSyntaxTree(state, Math.min(doc.length, last.to + 1), 50);
  if (!tree) return {};
  const block = selectedCodeLines(state, tree, first, last);
  if (block === null) return null;
  if (block === false) return {};
  const { target, node, closing, opening, start, end, fencePadding } = block;
  const prefixes = block.prefixesThrough(end);
  const configuredWidth = state.facet(codeIndentWidthPreference);
  const width = configuredWidth ?? getIndentUnit(state);
  const spaces = " ".repeat(width);
  const edits: ChangeSpec[] = [];
  const closingPrefix =
    direction === "outdent" && closing
      ? state.sliceDoc(closing.from, node.lastChild!.from)
      : null;
  let needsCandidateTree = closingPrefix === null;
  let continuation: string | undefined;
  let caret: number | undefined;
  for (let number = start; number <= end; number++) {
    const line = doc.line(number);
    const outer = prefixes.get(line.from) ?? line.from;
    const { body, overflow, retained, missing } = codeLineIndentation(
      state,
      line,
      outer,
      fencePadding,
    );
    const leading = /^[ \t]*/u.exec(line.text.slice(body - line.from))![0];
    const indentFrom = body - (overflow ? 1 : 0);
    const plain = fencePadding === 0 && outer === line.from;
    if (direction === "outdent") {
      if (!leading && !overflow) continue;
      const codeStart = line.text[body + leading.length - line.from];
      // The parsed closing line already proves its container prefix. A
      // nonblank body row that retains those bytes and cannot start a fence
      // stays in the same fenced block after reducing its code indentation.
      if (
        closingPrefix !== null &&
        (indentFrom - line.from < closingPrefix.length ||
          !line.text.startsWith(closingPrefix) ||
          !codeStart ||
          /\s/u.test(codeStart) ||
          codeStart === ">" ||
          codeStart === "`" ||
          codeStart === "~")
      )
        needsCandidateTree = true;
      const whitespace = " ".repeat(overflow) + leading;
      const remaining = Math.max(
        0,
        countColumn(whitespace, state.tabSize) - width,
      );
      edits.push({
        from: indentFrom,
        to: body + leading.length,
        insert:
          retained +
          (configuredWidth !== null
            ? trimIndentation(whitespace, remaining, state.tabSize)
            : plain
              ? indentString(state, remaining)
              : " ".repeat(remaining)),
      });
    } else {
      const at =
        mode === "tab" && range.empty
          ? Math.max(body, range.head)
          : configuredWidth === null
            ? body
            : body + leading.length;
      if (range.empty) caret = Math.max(body, range.head);
      const withinCode = at > body + leading.length;
      let prefix = missing;
      if (line.to === body && !overflow) {
        continuation ??=
          containerBreakText(state, node, "line")?.slice(1) ??
          state.sliceDoc(opening.from, target.from);
        const authored = state.sliceDoc(line.from, body);
        if (continuation.startsWith(authored))
          prefix = continuation.slice(authored.length);
      }
      if (configuredWidth === null && overflow && at === body) {
        edits.push({
          from: indentFrom,
          to: body,
          insert: retained + " ".repeat(width + overflow),
        });
        continue;
      }
      edits.push({
        from: at,
        insert:
          prefix +
          (configuredWidth === null && (withinCode || (plain && !prefix))
            ? state.facet(indentUnit)
            : spaces),
      });
    }
  }
  if (!edits.length) return {};

  const changes = state.changes(edits);
  if (needsCandidateTree) {
    // Reparse when a line might change the fence or its container ownership.
    const candidate = state.update({ changes, filter: false }).state;
    const mapped = {
      from: changes.mapPos(target.from, -1),
      to: changes.mapPos(target.to, 1),
      fenced: target.fenced,
    };
    const candidateTree = ensureSyntaxTree(
      candidate,
      Math.min(candidate.doc.length, mapped.to + 1),
      50,
    );
    const next = candidateTree && codeBlockNode(candidateTree, mapped);
    const nextClosing = next?.lastChild;
    const nextClosed =
      nextClosing?.name === "CodeMark" && nextClosing.from > mapped.from;
    if (!next || (target.fenced && Boolean(closing) !== nextClosed)) return {};
    let before = node.parent;
    let after = next.parent;
    while (before && after) {
      if (
        before.name !== after.name ||
        changes.mapPos(before.from, -1) !== after.from
      )
        return {};
      before = before.parent;
      after = after.parent;
    }
    if (before || after) return {};
  }
  return {
    changes,
    annotations: isolateHistory.of("full"),
    userEvent: direction === "indent" ? "input.indent" : "delete.dedent",
    scrollIntoView: true,
    ...(caret === undefined
      ? {}
      : { selection: { anchor: changes.mapPos(caret, 1) } }),
  };
}
