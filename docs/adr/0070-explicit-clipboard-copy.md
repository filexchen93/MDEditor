# 0070: Explicit clipboard copy operations

Status: Proposed (2026-10-17; runtime acceptance in progress)

## Context

A fresh local flow captures a partial bold selection, the More menu and searches
for Markdown/HTML copying. Ordinary copy already preserves semantic HTML, but
neither dedicated command is discoverable. These operations are documented in
[Typora's clipboard guide](https://support.typora.io/Copy-and-Paste/) and remain
explicit follow-up work in ADR 0032.

## Decision

Add Copy as Markdown and Copy as HTML Code to a Copy section in More and to the
command palette. Keep the existing Undo/Redo ordering in the palette. Markdown
copy defaults to Mod+Shift+C and participates in the existing persisted shortcut
settings, conflict checks and migration defaults. Its keyboard path applies to
the writing surface and toolbar, leaving unrelated inputs and open dialogs alone.

Source mode copies exact selected Markdown. Hybrid mode reads the parsed selected
semantics: partial bold, italic, strike, inline code and link labels retain their
formatting and destinations in valid Markdown. Full-document Markdown remains
the original source, including definitions and line endings. HTML Code writes
sanitized semantic HTML as plain clipboard text, without theme styling. Ordinary
copy retains its established Markdown/plain and rich HTML contract; default-copy
preferences and RTF remain separate follow-up work.

Reuse the selection traversal for both semantic outputs. Preserve headings,
quotes, tasks, ordered markers, selected table cells, code language and complete
math source. Resolve complete reference images without copying unrelated
definitions. Read all CodeText parts of a nested code block, project only its
outer container prefixes, and render a fully protected math span once even when
it covers a whole child paragraph. Keep the existing HTML wrappers for partial
math selections. Never interpret literal code/math punctuation as text styling.

Without a selection, copy the current line; inside an active preview cell, copy
the current cell content. A rectangular cell range becomes a standalone GFM
table with selected content and column alignments. Multiple text ranges preserve
their order and deduplicate repeated empty carets on the same line. Read-only
documents can copy. Empty targets do not overwrite the clipboard. Composition,
incomplete parsing and oversized requests give a useful retry message.

Read immutable snapshots without dispatching changes to the document or original
selection. Copy creates no undo step. Clipboard writing belongs to the shell via
the standard browser text API. Failures preserve the source and selection; stale
asynchronous results must not overwrite another document's notice or steal focus.
Bound copied input/output to 2,097,152 UTF-16 units and retain the existing parser,
node-count and depth budgets. These are bounded operations, not performance claims.

## Validation

Runtime acceptance is in progress. Preserve the initial absent-command failures,
fresh screenshots, the nested-code truncation baseline, math protection failures
and final fixed-build results separately. Native OS clipboard checks must follow
an app-initiated synthetic copy and report only whether it matches the expected
fixture, never print clipboard contents. This stage does not establish physical
IME behavior, screen-reader conformance, RTF support or complete Typora parity.

The current fixed build passes format/build/lint, 84 unit files / 2635 tests and
all 919 browser tests. The complete desktop run has 97 passing and 2 failing
tests: both retain a failing OS clipboard fixture-match assertion. The copy
workflow continues its source, focus, typing, undo and axe checks before asserting
the collected OS errors, so those interface checks are separately recorded as
passed. The native API is not mocked. A no-content Win32 diagnostic reports
OpenClipboard failure with error 5; WebView clipboard-read permission is prompt
and was not granted. System content matching and cross-application interoperability
remain unverified. See the [flow audit](../COPY_USABILITY_AUDIT_2026-10-17.md).
