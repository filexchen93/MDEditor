# 0057: Visible edit history

Status: Accepted (2026-10-15)

## Context

Undo and redo already work through CodeMirror shortcuts, including preview
cells, but neither command has a visible or searchable application entry.
Users should be able to discover these operations and see whether the active
document can execute them.

## Decision

Expose undo and redo through SourceEditor using the existing CodeMirror history.
After execution, restore focus to the source selection or the active preview
cell. Do not create a second history or rewrite the document to restore content.
Read-only editors reject these methods.

A view plugin publishes history availability immediately when a listener is
attached, then only when its two Boolean values change. The application attaches
the listener to the active document, including cached tabs and recreated editors.
History remains independent for each editor and survives mode changes.

At widths of at least 480 pixels, use two 32-pixel icon buttons before the other
toolbar controls. At narrower widths, put the same labeled commands and shortcut
hints in an Editing History section in More. Each command has exactly one
toolbar entry. Account for the buttons when measuring quick-format capacity;
move keyboard focus to More if a focused history button disappears on resize.
Keep the existing single toolbar Tab stop and skip unavailable commands.

The command palette provides Chinese and English search terms and the same
availability and execution path. Keep existing shortcut bindings unchanged.
Typora's [shortcut documentation](https://support.typora.io/Shortcut-Keys/)
informs discoverable menu hints; this is not a claim to copy its toolbar layout.

## Validation

Unit regression checks actual history grouping/branching, CRLF/Unicode content,
and retained history becoming unavailable in a read-only state. Browser workflows
cover source/hybrid formatting, restored selection, keyboard changes, independent
cached tabs, command search, narrow menus, resize focus, roving navigation and
preview-cell input focus. Final results and any failed attempts are recorded in
the [implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).

The three inspected current-build screenshots are stored under
`docs/assets/history-controls/`; geometry covers 320, 360, 479, 480, 540 and 1280
pixels, including the 480-pixel layout boundary. Screenshots do not establish
physical IME behavior or complete assistive-technology conformance.
