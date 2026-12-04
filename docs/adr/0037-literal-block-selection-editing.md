# 0037: Literal block body selections

- Status: Accepted
- Date: 2026-10-11

## Context

Selections within a code or math body bypassed the balanced selection path.
Combining these ranges with independent prose selections could remove style
boundaries. A replacement containing a code closing run, or a deletion joining
retained fragments into one, could end the block early. After mixed literal and
styled input, typing intent also dropped the literal lane's skip flag and could
leave the formatter's neutral `x` scaffold in the document.

## Decision

Adapt ranges whose endpoints remain inside the same top-level fenced-code body
or fully recognized multiline `$$` math paragraph. Edit these lanes literally,
then pass the other lanes and parked positions through the existing prose and
table adapters. Compose one transaction in original range order, retaining the
main cursor, unselected source and undo selection.

Use the established indentation command for selected Enter and Shift+Enter in
code. Prose retains paragraph and line-break behavior; table cells retain their
own breaks. A lone empty code caret still uses its existing command chain.
Selected raw bodies accept multiline replacement and paste without prose
escaping or paragraph conversion. Later typing remains separately undoable.

Inspect replacement edges, including deletion-only edits, for new closing runs.
Grow the original code fence marks when needed, preserving their character,
indentation, language metadata and longer existing closing marks. Retain the
literal skip flag in typing intent so subsequent input cannot enter the text
style formatter's neutral scaffold.

Source mode retains literal source editing. Delimiters and metadata remain on
that path. Read-only and composition guards remain in force.

## Boundaries and verification

This extends [ADR 0036](0036-mixed-table-and-prose-editing.md). Supported mixtures
include separate raw/prose or raw/table selections, empty prose carets and
parked positions between disjoint body selections. Code/math payloads and prose
payloads keep their respective meanings.

Indented code, nested containers, single-line `$$...$$` conversion, math bodies
split into multiple Markdown syntax blocks, internal math delimiter authoring,
cross-structure ranges with additional parked raw positions and oversized math
scans remain follow-up work. The existing math paragraph scan is bounded at
32768 characters. Unsupported adaptation returns no transaction and retains
the established source path; it does not assert that those cases have been
solved.

Exact source, independent Markdown HTML/math content, actual key bindings and
input filters, parked/main cursor positions, and undo are covered by unit
tests. Browser interactions use actual keyboard, pointer and system clipboard
operations. Native modifier events verify WebView handlers, not physical
keyboards or operating-system IME. Final artifact and acceptance evidence are
recorded in [the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
