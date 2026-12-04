# 0036: Mixed table and prose selections

- Status: Accepted
- Date: 2026-10-11

## Context

The table adapter accepted only table ranges. A separate prose range made the
whole edit fall back to literal source changes. Mapping an inactive cursor
through a cell's rewritten source could also move it away from its text.

## Decision

Classify each range by its original endpoints. Adapt supported top-level GFM
table ranges per cell, then edit the independent prose ranges. Compose the
changes and dispatch one transaction in the original range order, preserving
the main cursor and undo selection. Table skeletons and unselected content
remain in the original document.

Pass inactive cursor positions through the inline formatter's text mapping.
Retain these positions across cell rewrites, prose balancing and ordinary
character deletion. Enter and Shift+Enter support table selections mixed with
prose selections or empty carets. Cell breaks use `<br>`; prose keeps its
paragraph or source-line break semantics and typing style.

For multiline typed events, split only the active prose lanes into paragraphs.
Append cell newlines through the table input normalizer and raw code newlines
literally. Shorter payloads remain at their mapped text positions. A final empty
code-cell line retains code typing intent. Fence stabilization also considers
newlines that turn an existing delimiter run into a closing line, even when the
inserted text contains no delimiter character.

Markdown paste retains its own source syntax and links. Cut retains the existing
multi-range clipboard payload. Source mode continues literal editing. Later
typing is independently undoable from the composed event.

A Ctrl/Cmd drag ending over a link keeps its nonempty main selection instead of
activating the link. Ordinary modifier clicks retain their navigation behavior.

## Boundaries and verification

This extends [ADR 0035](0035-table-internal-selection.md); that document records
the earlier increment's boundaries. Supported mixtures include independent
table/prose selections, empty carets, multiple tables and inactive positions
within rewritten cells. Code/prose multiline caret input is also covered.

This does not extend arbitrary selections inside the same code or math block,
nested tables, table separator/gutter endpoints or cross-structure ranges with
additional inactive raw-block carets. Partial link metadata, protected math,
composition and read-only content retain their guards. Unsupported adaptation
returns no transaction, allowing the established source path to handle it.

Exact source, independent Markdown HTML, main-cursor and undo checks, actual
browser interactions, WebView handlers and artifact identity are recorded in
[the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md). Complete
synthetic native modifier events verify handlers, not physical keyboards or
operating-system IME behavior. This is an MDEditor contract; it does not claim
that every interaction matches Typora.
