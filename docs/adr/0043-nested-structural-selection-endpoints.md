# 0043: Nested structural selection endpoints

- Status: Accepted
- Date: 2026-10-12

## Context

Cross-block selections resolved endpoints to a document child. In a nested
list or quote this hid the code, formula or table endpoint. Editing then used
source deletion and could remove unselected delimiters, container prefixes or
cell formatting. The previous structural newline path also treated every
non-table lane as an unprefixed newline when any lane started in a table.

## Decision

Resolve the nearest supported prose or raw block. Expand raw endpoints only in
the internal deletion plan, preserve prose through the balanced editing path,
then reinsert the unselected raw fragments in one composed transaction.
Canonical Markdown remains the only document state.

For fenced code retain opening metadata, body whitespace, parsed continuation
and closing source. Complete multiline dollar formulas in a paragraph or task use the
local container projection to map body positions back to canonical source.
Table fragments use the shared source transport to retain physical row
prefixes, column alignment, balanced cell styles and remaining rows.
For formulas that start task content, retain the entire task node including
its checkbox marker. Splitting at the dollar opening instead could introduce
a line-leading style boundary that parses as an HTML block and hides emphasis
in the retained prose.

Construct block separators from the parsed continuation. Enter and Shift+Enter
retain literal body semantics; prose uses its existing paragraph/container
rules, and table cells use their existing inline break convention. Separate
table break lanes from the remaining carets, map positions and style effects
through each transaction, and restore the original main selection.
Input and paste reuse these retained endpoints and existing context-specific
normalization. The operation remains one undo step; subsequent typing is
independently undoable.

## Boundaries and verification

This extends ADR 0034 and ADR 0041. The accepted scope is supported endpoints
within the same parsed container, disjoint active ranges, and complete multiline formulas
inside one paragraph/task. Seven quote/list/task layouts cover forward and
reverse edits, deletion, input, multiline input, paragraph/line breaks, paste,
code-to-formula endpoints, table alignment and exact source/selection undo.

Different-container joins, indented code endpoints, formulas split across
Markdown nodes, table separator/marker endpoints, additional parked carets
inside rewritten raw fragments, very large selections and physical system IME
remain follow-up work. Existing guarded source paths still handle unsupported
cases. This does not establish full Typora parity.

Browser and desktop acceptance results, artifacts and screenshots are recorded
in [the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
