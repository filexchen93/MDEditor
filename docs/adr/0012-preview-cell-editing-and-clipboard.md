# 0012: Preview cell editing and structured clipboard

- Status: Accepted
- Date: 2026-09-30

## Context

The user authorized the Typora experience improvements and reported large blank
areas after preview tables. Text replacement decorations retained the original
source line boxes. Table editing also expanded the whole table into source.

## Decision

Keep Markdown and the parent CodeMirror history canonical. A table preview may
host one transient native textarea for the active cell. Every input immediately
dispatches a bounded Markdown transaction; the textarea has no independent saved
document or undo history. A state field holds the table range and cell address.
Input-range metadata preserves typed whitespace without repeatedly consuming or
adding the original cell padding. External changes and undo derive the input
again from Markdown. Composition retains the same input DOM. Synthetic
composition tests do not establish physical system IME behavior.

Cell edits preserve surrounding source. Row/column operations and rectangular
paste replace only the affected table as one undoable transaction. TSV/HTML table
paste may expand its rows and columns within explicit limits. The source action
positions the parent editor at the selected cell. Export continues to derive
only from Markdown and never includes editor controls.

The same state field holds a rectangular cell selection. Shift selection,
TSV/HTML copy, fill/clear and locally authorized row/column drag operate on the
canonical table. Dragged columns retain their alignment. Only the current cell
participates in the table's tab order; the toolbar supplies keyboard structural
operations. Empty selection announcements remain hidden. A table-only document
can hold an idle preview without inventing an extra blank Markdown paragraph.

Only source lines represented by a multiline preview receive zero-height
continuation decorations. Actual blank paragraphs outside those ranges retain
their height. Source activation removes the decorations normally.

Text preview activation derives a bounded character map from source syntax and
rendered text, excluding markers, URLs and HTML tags/attributes. It maps escapes,
entities and repeated visible text; unresolvable coordinates fall back to an
editable source position. Math and diagrams activate their expression/code body.
This mapping is neither persisted nor embedded in exported documents.

Reference images use the first normalized definition and count image/link usages
in the current document. Updating a shared destination is explicit and requires
a complete parse and unchanged definition/usage count. Description-only edits
retain the target of shortcut/collapsed references. Default address edits still
detach only the selected image. Resolved destinations retain the existing native
filesystem authorization boundary.

Clipboard HTML is parsed in an inert template and converted to a bounded
Markdown subset. Active elements and dangerous destinations are not imported;
image references are not fetched. A 2 MiB conversion limit, node/depth budgets
and table dimensions bound synchronous conversion work. Ctrl/Command+Shift+V
and pasting inside code preserve plain text. Clipboard line endings are
normalized into CodeMirror Text, which retains the destination document's
configured line separator on save. Copy supplies canonical plain Markdown,
sanitized HTML and a private Markdown MIME type for exact internal round trips.

## Consequences

The table input requires browser regression for selection, whitespace,
composition, native clipboard, focus, undo and accessiblity. It must never retain
an unsaved cell buffer when another document or mode is selected. General
rich-text DOM editing and whole-document HTML serialization remain excluded.
Merged HTML cells currently fall back to readable text rather than claiming GFM
supports row/column spans. Native platform clipboard/IME results must be recorded
separately from Chromium tests.
