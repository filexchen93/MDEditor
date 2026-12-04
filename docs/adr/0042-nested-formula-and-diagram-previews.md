# 0042: Nested formula and diagram previews

- Status: Accepted
- Date: 2026-10-12

## Context

Complex fenced previews read only their first CodeText child. Nested quote
markers split that body into multiple children, truncating formulas and graphs.
Dollar formulas inside containers were not consistently recognized; raw and
normalized scans could also produce duplicate list-only formula previews.
The normalized body was no longer a substring of canonical source, so deriving
activation with indexOf could land on an opening delimiter. Formatting feedback
could interpret formula punctuation as Markdown styles.

## Decision

Project only the local syntax range through parsed container prefixes. Preserve
body spaces, tabs, quote characters and physical line boundaries, with a map
from projected offsets back to canonical Markdown. The projection is disposable
view/editing context, never document state. Protected math and literal body
recognition share this projection, including formulas that start task content.

Read supported fenced formula/diagram bodies through the existing code reader,
including every CodeText fragment and intervening blank lines. Honor block-math
and Mermaid feature switches. Read dollar formulas from projected paragraph/task
source, replace an equivalent raw scan result and retain canonical source in
the preview metadata. Formula recognition retains the 32768-character budget.

Carry an explicit editable body position into complex widgets. Preview activation
uses that source offset rather than finding the projected text inside prefixed
Markdown. Rendering, source activation and formatting protection preserve the
same canonical document. Normal rendering rejection still leaves editable source.

## Boundaries and verification

This extends [ADR 0041](0041-nested-literal-body-editing.md). It covers supported
nested fenced KaTeX/Mermaid and complete dollar formulas in one parsed paragraph
or task. Formulas split into several Markdown blocks, unbounded mathematical
source, cross-structure endpoints, complex joins and physical system IME remain
follow-up work. It does not establish complete Typora parity.

Regression fixtures cover seven container layouts, full body text and blank
lines, exact source offsets, task-first formulas, disabled features, formatting
feedback and document preservation. Browser and desktop checks verify rendered
formula/graph output, source activation, subsequent input and undo; screenshots
are checked separately from source assertions. Final acceptance and artifacts
are recorded in [the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
