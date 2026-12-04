# ADR 0022: Link editing and sized table insertion

Status: Accepted

Date: 2026-10-10

## Context

The link action inserted an address placeholder or removed an existing link. A user could not edit its address through the toolbar. Table insertion always created the same three-column table. These operations required source cleanup before writing could continue.

## Decision

Use the same link dialog from the toolbar, command palette and Ctrl/Command K, including preview table cells. Prepare its target from canonical editor state. Read inline, autolink and resolved reference syntax; keep an unchanged rich label and title. Address changes to a reference convert only the selected usage, while label-only changes preserve its shared destination. An unchanged submission preserves the original source. Explicit removal retains the label's Markdown.

Validate addresses before editing and explain errors in the dialog. Preserve heading/list prefixes and table structure. Reject selections across code, existing links or table separators rather than generating nested or structurally invalid links. File destinations are portable relative paths; the existing authorization and activation flow still controls opening them.

Choose table columns and data rows before insertion, with common sizes and a bounded visual preview. The header is additional to the data-row count. Insert after the containing top-level Markdown block, retaining selected text and existing spacing. Focus the first data cell. The supported range is 1–20 columns and 1–100 data rows.

Capture the owning editor, document, source and selection when opening a dialog. Cancel restores that selection; apply requires the same editor and source, then returns focus after the modal leaves the DOM. Edits use local canonical transactions with isolated undo. The dialogs do not keep a second editable document state.

## Consequences

Common link and table operations can finish without editing placeholders. Shared references and rich text survive local edits. The actual text, selection, undo, keyboard behavior, responsive layout and accessibility semantics are covered by editor and browser tests; the desktop suite exercises the same flows in the native WebView.

This work does not establish complete Typora parity. Complex partial-format boundaries, image-entry refinement and remaining cross-block editing consistency remain in the writing-usability plan. Bounded syntax parsing can leave unresolved references unavailable; a missing destination requires user input rather than an invented URL.
