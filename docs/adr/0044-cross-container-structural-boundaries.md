# 0044: Cross-container structural boundaries

- Status: Accepted
- Date: 2026-10-12

## Context

Structural endpoint editing reused the left raw block's continuation for both
ends. It could pull outside prose into a quote, remove a surviving right quote
or list item, or merge sibling item identities. Right task markers and heading
metadata also disappeared when ordinary prose balancing removed the selected
opening portion. Paste treated a formula task as prose and recreated its marker
even though the retained raw fragment already restored that task.

## Decision

Read the parsed list-item/blockquote ancestor paths of both endpoint blocks.
Keep their common ancestors and restart only the surviving right branch.
Derive blank-line prefixes from the common container's content column and
restore right list markers at their parsed columns. Unselected raw body text
and its original continuation remain unchanged. These are disposable source
transport decisions; canonical Markdown remains the only document state.

Retain task identity in the restarted branch. Attach its original checkbox to
ordinary task prose, or leave a valid empty task paragraph before a surviving
code/table/nested-container block. A task-first formula already owns its checkbox
in the raw fragment and must not receive another one. Restore right ATX heading
markers, and insert the original Setext underline at the mapped end of its
retained title. Preserve both heading levels and original underline source.

Exclude recognized literal bodies from prose paste contexts. Pasting before a
retained formula task leaves one task and a writable prose caret. Existing
literal fence growth, cell normalization, style effects, main-selection mapping
and independent undo continue to apply across the reconstructed boundaries.

## Boundaries and verification

This extends ADR 0043 for supported cross-block raw/prose endpoints across root,
quote, list and task branches, including common outer containers and sibling
items. Static scene sources and explicit retained-source expectations are shared
by core/browser/desktop tests. Independent Markdown rendering verifies surviving
emphasis, checkboxes and Setext levels. Cases cover both selection directions,
deletion, typing, paragraph/line breaks, multiline/paste, subsequent input,
mixed code/table selections, Unicode, fence collisions and exact undo.

Additional parked carets inside rewritten raw fragments, indented-code endpoints,
marker/separator endpoints, formulas split across Markdown nodes, unbounded
selections and physical system IME remain follow-up work. This does not establish
complete Typora parity or a published release.

Final artifacts and runtime acceptance are recorded in
[the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
