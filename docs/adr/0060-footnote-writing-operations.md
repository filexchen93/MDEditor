# ADR 0060: Footnote writing operations

Date: 2026-10-15

Status: Accepted

## Context

Footnotes are part of the enabled Markdown profile and already render in safe
HTML. Starting or editing one still requires manually managing both ends of its
source. The [Typora reference](https://support.typora.io/Markdown-Reference/)
includes footnote references and definitions among its writing extensions.
The toolbar should expose the existing capability while preserving document
structure, selection and history.

## Decision

- Add one insertion action and palette aliases for footnotes. A multiline dialog
  opens at the current reference or definition, or prepares a new reference after
  the selected prose. Opening and cancellation do not edit source; empty content
  stays in the dialog with a focused, labelled error.
- Generate the first unused positive numeric identifier, conservatively reserving
  every raw label, including unresolved references and literal examples. Existing
  identifiers retain their spelling; matching follows the renderer's case-folded
  keys. Missing definitions are completed without duplicating references. Shared
  definitions update all uses; duplicate definitions are disclosed and the first
  effective definition is edited.
- Index notes in separate parsed document/list-item/quote scopes. Source
  projections strip only the selected scope and its ancestors. Flattening all
  containers together could consume an unrelated following indented block.
  Keep source coordinates, original opening syntax, container continuation and
  the immutable document snapshot in the prepared target.
- Add a new definition immediately after the complete top-level block containing
  its reference. This works in tables, headings, tasks and nested prose, and
  avoids appending a definition inside an unrelated unclosed fence at EOF.
  Selected text remains unchanged. Preserve closing heading marks, line separators
  and surrounding bytes with local insertion/replacement transactions.
- Share one definition reader between extension-range collection and the Marked
  tokenizer. Blank-separated paragraphs belong to the note only when followed by
  an indented continuation. The outer Markdown lexer continues to determine
  container ownership. New multiline definitions use four-space continuations,
  including blank rows.
- Preserve unchanged definitions byte-for-byte. Changed definitions rewrite only
  their own range. Reject read-only/composing edits and changed source snapshots;
  UI submission additionally checks the active document and editor identity.
  Isolate history and record the resulting caret, so insertion/editing, subsequent
  prose and undo/redo remain independent.
- Keep a preview table cell active if a new definition is inserted at its old end:
  when mapped table transport fails, recover only the parsed table with the same
  start that contains the current selection. Exclude the separate following block
  from the cell's source range and preserve focus and Tab navigation.
- Treat references and definition labels as source metadata during text-style
  commands. Protect resolved and unresolved identifiers, including partial
  selections and references in an expanded enclosing style. Keep marker bytes
  in selection mapping and history, but omit them from style changes and toolbar
  feedback. Direct source replacement remains available. Recognize markers only
  outside literal syntax and honor the configured footnote feature.
- Do not activate references as ordinary file links or wrap them with the link
  command. A Lezer Link starting with a footnote reference may include a suffix
  that the output parser treats as ordinary text; preserve the footnote meaning
  in this case as well. Note editing still uses the shared source-backed dialog.

## Consequences

Footnote creation and shared editing use the canonical Markdown source and the
existing renderer, undo stack and dialog lifecycle. No native file or permission
boundary changes. The command refuses protected code, math, HTML, link destinations
and front matter, and waits for a complete syntax parse within its budget.
Navigation is covered by [ADR 0061](0061-footnote-source-navigation.md).
Preview numbering consistent with export and native Word footnote structures
remain separate parity work.

Runtime evidence and exact validation scope are recorded in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
