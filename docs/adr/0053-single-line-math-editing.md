# 0053: Single-line math editing

Status: Accepted (2026-10-15)

Date: 2026-10-15

## Context

A complete single-line dollar formula was previewable, but inserting a line
break left its delimiters on body lines. Markdown then treated formula content
as prose, headings or lists. Selected formula text was also excluded from the
literal selection path. Default newline indentation could trim body whitespace.

## Decision

Treat body positions of complete single-line dollar formulas as literal ranges.
When an edit introduces physical lines, place the existing dollar delimiters on
their own lines, preserving every formula-body character and its outer parsed
quote/list/task container. Clearing the entire body leaves a writable empty
multiline formula. Do not copy task markers into continuation lines. Normalize
tabbed continuation prefixes according to the parser's distinction between
initial and continued quote markers; already-valid multiline prefixes remain
unchanged.

Compose delimiter scaffolding with the existing code-fence and body changes in
one Markdown transaction. Map insertion spans, active carets and parked positions
through the scaffolding, keeping formula-end carets inside the body. Combine
formula and prose/cell edits without changing the main selection index. Use the
literal newline path so unselected body whitespace is retained.

Mark literal edit transactions that need their canonical result selection
recorded. The editor's public dispatchTransactions callback applies each real
transaction and then records that selection in a selection-only transaction.
This supplies history with the actual caret instead of mapping a nonempty source
range through newly inserted delimiters. Ordinary typing retains its existing
undo grouping; the record itself changes no document bytes.

Source mode, disabled block math, escaped dollars, inline code and code-block
content keep their existing semantics. Read-only guards and the existing 32768
character math-recognition bound remain. Markdown is the sole stored document;
no AST or normalized copy replaces it.

## Validation

The baseline reproduces 72 failures across root, quote, list, ordered list,
checked task and tabbed quote/list layouts. Tests cover Enter/Shift+Enter,
multiline typing/paste, forward/reverse ranges, bare carets, blank lines and
Markdown-shaped literal payload, exact source, body preview, continued Unicode
input, undo/redo and fresh input after redo. Additional cases cover body edges,
empty body, retained whitespace, multiple formulas with prose and parked carets,
main index, Source mode, read-only state and disabled/protected syntax.

All 2240 unit tests in 72 files, formatting, build and lint pass. The 100 added
core cases include parked formula edges and unaffected positions. Chromium
passes 24 focused and 794 full cases; Edge 155 WebView passes 83 full cases,
including DOCX export, with both fresh-process recovery phases passing. Native
input helpers do not establish physical keyboard or system IME acceptance.

Frontend HTTP/disk and native artifact hashes stay consistent across runs, and
owned processes exit. The isolated production browser benchmark passes existing
thresholds: 1 MiB/10 MiB input-to-paint P95 is 96.7/149.1 ms, outline readiness is
223.7/2482.8 ms, and 59 long tasks total 5571 ms with the longest 206 ms. These
measurements do not establish native or same-hardware Typora performance parity.

Early failures, corrections and runtime acceptance are tracked in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md). Actual system IME,
visual parity and whole-app Typora performance parity remain separate work.
