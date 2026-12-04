# 0035: Selection editing within a GFM table

- Status: Accepted
- Date: 2026-10-11

## Context

Cross-block selections retained partial table endpoints, but a linear selection
inside one table still fell back to source deletion. Crossing a cell separator
or the alignment row could destroy the columns and unselected text.

## Decision

For selections whose endpoints lie in the trimmed content of a top-level GFM
table, edit each intersected cell as inline prose in an internal state. Retain
the real document's reference definitions and the cell's GFM pipe/break context.
Dispatch only the composed changes to the actual cell content. Preserve the
header, alignment row, row count, gutters and all unselected cells.

- Delete and cut retain partial styles, link destinations/titles and shared
  reference identities. Selected complete cells become empty; rows stay in the
  table. Complete visible labels leave no empty formatting or link shells.
- Typed text inherits the selection start's style/link. Pipes are escaped and
  actual newlines use cell breaks. Inside inline code, a transported newline
  closes the code run, emits a break and opens the next run; literal `<br>` text
  in the code stays literal. Later typing continues at the retained caret.
- Markdown paste retains its own styles and links within the starting cell.
- Enter and Shift+Enter encode a cell break. Style intent survives Shift+Enter
  and applies to subsequent typing.
- Disjoint supported table ranges retain the main cursor. The composed edit is
  one undo step and restores the original selection direction; later input is
  independently undoable.

This is MDEditor's editing contract, not a claim that every detail matches Typora.
Source mode retains literal editing. Existing rectangular preview-cell editing
keeps its own contract.

## Boundaries and verification

This increment covers supported nonempty linear ranges in top-level tables,
including same-cell, cross-cell, cross-row and header-to-body selections. Nested
tables, separator/gutter endpoints, mixed table/prose selections, parked carets
inside rewritten cell fragments and arbitrary selections inside other raw
blocks still need work. Partial link metadata and inline math
retain their source-path guards. Composition and read-only guards still apply;
synthetic events do not prove physical keyboard modifiers or operating-system
IME behavior.

Exact source, independent Markdown HTML, actual browser/WebView interactions,
undo and artifact identity are recorded in
[the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
