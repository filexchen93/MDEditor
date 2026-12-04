# ADR 0059: Diagram template insertion

Date: 2026-10-15

Status: Accepted

## Context

MDEditor already renders Mermaid, but starting a diagram requires remembering its
fence and syntax. Typora's [diagram documentation](https://support.typora.io/Draw-Diagrams-With-Markdown/)
documents Mermaid flowcharts, sequence, class, state, Gantt and pie diagrams.
These common forms should be discoverable from the writing toolbar and palette.

## Decision

- Offer one “插入图表” picker under the insertion group, searchable by Mermaid,
  Chinese diagram names and English syntax names. Keep the quick toolbar compact.
- Store six fixed templates and editable label ranges in editor-core. Preview
  through the existing lazy-loaded, strict Mermaid renderer. A detached render
  target and abort signal prevent obsolete preview results replacing the current
  choice. The document is unchanged until insertion is submitted.
- Insert one fenced Markdown block after the block containing the selection's
  far end. Keep every original character; never serialize or replace the document
  or consume selected prose. Preserve the nearest list item and quote prefixes,
  including empty containers, tasks and lazy continuation lines. At paragraph
  ends resolve toward the preceding Markdown node; mounted HTML/JS syntax trees
  cannot determine Markdown block ownership.
- Treat front matter as one document-level range. Refuse insertion from raw HTML
  blocks/comments or an unclosed code fence that could absorb a new diagram.
  Require a complete bounded syntax parse rather than guessing a block end.
- Use document line separators for inserted bytes and document coordinates for
  the selected Chinese label. Record the resulting literal selection and isolate
  history so one undo restores the original source/selection and redo restores
  the editable label. SourceEditor also refuses insertion during composition.
- Reuse document identity, editor identity and source snapshots from the link/
  table dialogs. A changed document requires reopening the picker. Cancel returns
  the original selection and focus. An insertion error leaves the picker open.

## Consequences

Diagram creation gains a visible entry and useful examples without adding a
second document model or a new renderer/security boundary. Templates remain
ordinary Mermaid Markdown and can be edited in source or hybrid mode. Gantt
dates are fixed example data, not a live scheduling system. This does not claim
support for Typora's separate `flow`/`sequence` dialects or every Mermaid form.
The preview palette stays readable on a white canvas even in dark application
themes. A very large document whose parse cannot finish within 50 ms may need
another insertion attempt after its syntax tree has caught up.

Regression evidence is tracked in the [implementation record](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
