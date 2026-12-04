# ADR 0061: Footnote source navigation

Date: 2026-10-16

Status: Accepted

## Context

Footnote insertion and editing preserve source, but following a reference still
requires finding its definition manually. Shared references need a return path
to the particular occurrence being read. The
[Typora reference](https://support.typora.io/Markdown-Reference/#footnotes)
also describes inspecting note content by hovering over its superscript.

## Decision

- Reuse the source index from footnote writing operations for navigation. Cache
  by immutable document, Markdown profile and complete syntax tree. Selection
  changes reuse the index; source/profile/parser changes invalidate it. Only
  explicit commands and hover/focus inspection request this whole-document
  index, keeping it outside the decoration-building path.
- Resolve the first valid case-insensitive definition and land at its prose.
  Record the exact reference occurrence in an editor-local state field. Map its
  bounds through document changes and validate them against the current index
  before returning. Fall back to the first valid reference if the occurrence
  is gone or the definition was opened directly. Return immediately after the
  reference for continued writing. Missing pairs never become file targets.
- Navigation dispatches only selection/effects and scrolling, with document
  history disabled and an explicit history isolation boundary, preventing rapid
  typing at the destination from merging into an earlier edit containing it.
  Actual prose edits keep their independent undo/redo history.
  Read-only documents can navigate. Code, math, HTML, images, link destinations,
  front matter and disabled footnote profiles retain existing protection.
- Add a discoverable More > Navigation action and searchable palette command.
  Keep navigation available independently of write permission. Put Navigation
  before insertion groups so it is immediately visible at narrow widths.
- In source/hybrid prose, Ctrl/Cmd+Enter follows a note or ordinary link before
  the default blank-line shortcut. If neither handles it, the original shortcut
  remains available. Ctrl/Cmd+Alt+Enter specifically navigates notes. A normal
  preview click/Enter keeps editing source; modifier activation navigates.
- A definition preview keeps source editing and a separate accessible return
  button. A reference exposes its note content as a bounded plain-text hover
  title. Neither injects source as executable markup.
- Preserve the table cell's Ctrl/Cmd+Enter add-row action. Ctrl/Cmd+Alt+Enter
  and the toolbar can follow a reference from its input. Remember cell intent,
  then resolve the current parsed source cell when returning, restoring its
  editing field, selection, input focus and Tab behavior. Do not store stale
  row/column coordinates across note edits.

## Consequences

The navigation state belongs to each editor and does not cross document tabs or
replace canonical Markdown. No native file, permission or export boundary changes.
Preview identifier display, sequential numbering and native Word footnote
structures remain separate work. Exact runtime scope and evidence are recorded
in the [implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
