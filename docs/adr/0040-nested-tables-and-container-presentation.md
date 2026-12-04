# 0040: Nested table transport and container presentation

- Status: Accepted
- Date: 2026-10-12

## Context

Hybrid code and table rows overrode a quote's border and used the full text
column. List continuation paragraphs lost their visual indentation; nested
quotes shared one border. A table's first pipe excluded its outer prefix, but
later rows still contained list/quote prefixes. Pure table parsing treated
those prefixes as cells and prevented direct editing. Adjacent paragraph
commands navigated around the complete outer container.

## Decision

Read a table through parsed line prefixes. Keep an independent GFM body model,
exact body offsets and original per-line outer prefixes. Cell edits remain
local; table structure edits serialize only the table and restore its prefixes.
New rows use the current container continuation. Preview rendering, cell/range
editing, navigation, clipboard and row/column operations use the same transport.
Separator endpoints and unsupported cross-structure endpoints keep their guards.

Find the closest complete block for adjacent navigation. Skip structural marker
siblings and then consider ancestor neighbours. New paragraphs beside a nested
table remain in its current container; the previous complete-list exit contract
is superseded. Enter on an empty container retains the existing exit command.

Derive each visible line's list and quote path from syntax. Give continuation
paragraphs, code and tables the same content inset; draw one guide for each
quote level independently of code borders. Present list numbers, bullets and
task controls in the gutter without changing source. Preserve body spaces,
tabs and literal quotes. Restore the exact prefix when editing its source;
read-only prefixes remain presented. Task events retain their independent
handling, so clicking a control does not trigger prefix remounting.

Only visible line context is materialized. Number marker widths use the first,
last and current parsed item rather than scanning a whole long list on every
keystroke. Presentation widgets are disposable and preserve the canonical
prefix for source transport; they do not become document state.

## Boundaries and verification

This extends [ADR 0039](0039-container-block-paste.md). It covers supported
nested GFM tables, cell text ranges and container presentation. Arbitrary
nested code/math selections, prose-to-nested-raw endpoints, complex joins,
math/diagram source adaptation and physical system IME remain follow-up work.
It does not establish complete Typora parity, screen-reader certification,
foreign application clipboard interoperability or release performance.

Tests check exact source, independent Markdown table paths, caret mapping and
undo. Browser checks also compare actual content and guide coordinates,
Clipboard API text, pointer input, task controls and prefix editing. Windows
Clipboard API readback can use CRLF; tests normalize only that line transport
and still compare every content character. Native events verify WebView
handlers, not physical keyboard or operating-system IME. Final acceptance and
artifacts are recorded in [the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
