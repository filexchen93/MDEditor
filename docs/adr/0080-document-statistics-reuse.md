# ADR 0080: Reuse immutable document statistics

Date: 2026-10-21

Status: Accepted

## Context

A large-document browser regression loses document statistics after repeated source/hybrid mode changes. A running task required the entire captured `EditorState` to remain identical, so unrelated mode/configuration updates could cancel it without scheduling a replacement. Separate native profiles show statistics work in slow input windows, while small selection changes unnecessarily recount unchanged documents.

## Decision

- Scan immutable CodeMirror text with sequential line iterators, and await a yield only at the existing approximate 8 ms slice boundary.
- Keep completed numeric document totals in a weak cache keyed by immutable `Text`. Clone cached values on storage and retrieval. Recompute after an edit creates a different document; calculate selection statistics separately.
- Accept a result while its generation, listener, document and selection remain current. Ignore selection transactions that do not actually change the selection. Unrelated configuration changes may finish a valid task.
- Reuse the non-global whitespace pattern without changing normalization, counting definitions, selected line boundaries or cancellation semantics.
- Keep Markdown canonical, all statistics enabled, and recovery, history and file I/O unchanged. Compare old/new Unicode results, reproduce the mode-change failure, and retain exact native source/disk/latest-recovery checks during performance diagnostics.

## Consequences

Selection-only work can reuse document totals. Cold documents, edits, large selections and unusually long individual lines retain scanning costs. Weak keys avoid strong retention of the document, but this decision does not establish peak memory bounds or incremental statistics.

Native input timings, CPU profiles and model throughput are different evidence. Profiling overhead is excluded from unprofiled ABBA results. All 2832 unit and 1033 complete browser checks pass, as do 745 before/after Unicode equivalence cases. Four native runs restore exact source/disk and latest revision-400 recovery. Their after-run hybrid P95 values are higher than both baselines, so no stable native input-tail improvement is accepted. This decision accepts statistics correctness and reuse; physical input, Chinese OS IME, full native acceptance and overall Typora parity remain open. See the [audit](../STATISTICS_INPUT_USABILITY_AUDIT_2026-10-21.md).
