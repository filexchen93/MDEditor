# ADR 0087: Reuse statistics for unchanged text subtrees

Date: 2026-10-23

Status: Accepted

Partially supersedes [ADR 0080](0080-document-statistics-reuse.md) for cache granularity and the cost of edits. Its counting, publication, cancellation and source-fidelity contracts remain.

## Context

The whole-document weak cache avoids rescanning after selection changes, but every edit creates a new root. An authenticated baseline model of the existing 10 MiB corpus scans all 611493 lines after inserting or removing a single character at the start, middle or end. Each recount takes roughly 2.2–2.7 seconds in that Node model, independently of application input timing.

## Decision

- Use the public immutable CodeMirror `Text.children` tree. Its children have intervening line breaks, so per-child word and normalized character totals are additive without joining strings or changing token boundaries.
- Keep completed numeric totals in the existing weak map for both leaves and branches. Edits reuse unchanged child identities. Sum words and character totals; derive lines from the current text node and reading time from its total words.
- Use one shared approximately 8 ms scanning budget across the traversal. Only leaf line iteration scans characters; do not allocate a promise for each line. No Worker or new scheduler is introduced.
- Keep only numbers in cache values. Do not retain text nodes or editor states through the values. Copy document totals before returning them to callers. A cancelled task may leave completed immutable child totals available, but never caches an unfinished subtree or publishes a stale document result.
- Preserve separate clipped selection counting, generation/document/selection validation, NFC counting definitions, Markdown bytes, editor history and all recovery/file operations.
- Require deterministic work-bound regressions against old source, independent whole-text count comparisons, real application editing/undo coverage and complete project/browser checks. Model timing and heap diagnostics do not establish native input latency, physical IME or peak memory acceptance.

## Consequences

The four-round local ABBA model reduces warmed local-edit work to 32–37 lines and approximately 0.14–0.32 ms for this corpus. All count and restored-source checks agree. Cold scanning still visits the whole document and is slightly slower; the measured warm model heap is about 2.37 MiB higher for this 10 MiB document. This diagnostic does not isolate retained cache metadata from asynchronous work or establish peak process memory. These are explicit tradeoffs for eliminating repeated full scans during writing.

Final gates pass: 2852 unit checks, six focused and 1116 complete browser checks, and a default-feature native Release compile. All final command exits are zero. Four normal Chrome screenshots preserve exact Unicode source, counts, undo and mode/selection behavior. The archive verifies 73 raw artifacts, 275 inputs, 162 frontend files and the independent executable.

Single exceptionally long lines, cold documents, large selections, application/native input tails and overall memory behavior remain open. This decision does not claim those requirements complete. Detailed evidence is tracked in the [audit](../STATISTICS_TREE_REVIEW_2026-10-23.md).
