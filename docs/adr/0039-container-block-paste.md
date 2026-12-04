# 0039: Container block paste and Source clipboard policy

- Status: Accepted
- Date: 2026-10-12

## Context

Hybrid block paste at a collapsed prose caret used the source fallback. Inside
a styled link this could place fences in the label. Selected block paste also
used regular-expression prefixes, losing interleaved list/quote containers.
The caret could remain at the closing fence, so the next character modified
the pasted block. Source mode converted external rich HTML and TSV instead of
preserving the clipboard's plain source.

## Decision

Resolve prose and its list/quote ancestry from parsed syntax. Balance the
retained inline styles and links around collapsed carets as well as selections.
Prefix each pasted block line and blank separator with the current container's
continuation. Keep the original task marker or ordered number when a retained
right fragment belongs to another item; retain heading levels, shared link
definitions, titles and payload trailing newlines.

Place the caret in an explicit prose continuation after the inserted block,
before any retained right fragment. Later typing has its own undo step and
does not inherit the right fragment's link or append to a closing fence.
Compose deletion, caret preparation and insertion into one paste transaction,
preserving independent ranges and the main selection.

Source mode always chooses `text/plain`. Hybrid keeps the established rich
HTML/TSV conversion, exact self-owned Markdown payload and plain-paste shortcut.
[Typora's official clipboard documentation](https://support.typora.io/Copy-and-Paste/)
supports this mode distinction. The precise container and post-block caret
transaction is an MDEditor contract, not documented Typora behavior.

## Boundaries and verification

This extends [ADR 0038](0038-nested-prose-container-editing.md). It covers prose
carets and retained prose endpoints, including interleaved containers, tasks,
ordered items, ATX/Setext headings and independent raw/prose/table lanes.
It does not establish arbitrary nested code/table/math endpoint editing,
complex joins, physical IME or foreign desktop clipboard interoperability.
Multilevel quote and nested code preview presentation remain separate work.

Verification checks exact Markdown and independent Markdown structure, link
identity, post-block input, multi-caret mapping and separate undo steps.
Chromium uses real system clipboard keyboard actions; desktop tests dispatch
complete clipboard events through actual WebView handlers, which is not an
operating-system clipboard test. Evidence and acceptance are recorded in
[the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
