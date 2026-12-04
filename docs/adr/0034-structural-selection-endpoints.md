# ADR 0034: Retained structural selection endpoints

- Status: Accepted
- Date: 2026-10-11

## Context

The hybrid editor balanced prose fragments when a selection crossed whole raw
blocks, but a selection starting or ending inside code, block math or a table
fell back to literal source deletion. Removing part of a fence or a table row
could leave the unselected content without its original structure.

## Decision

For cross-block selections with supported top-level endpoints, expand the raw
endpoint to a complete block in an internal state, use the existing balanced
prose deletion, then insert the retained structural fragments. Dispatch only the
composed transaction, preserving selection direction on undo and the main cursor
for disjoint ranges.

- Fenced code retains its language, literal body and matching delimiters;
  indented code retains its indentation. Separate code blocks keep their own
  languages. A newly inserted closing fence grows both enclosing markers without
  changing the literal payload.
- Standalone block math retains its delimiters and raw body.
- GFM tables retain column count and alignment. A left fragment keeps its header
  and preceding rows; a right fragment uses an empty header when the original
  header was selected. Selected cells are empty and selected complete rows are
  removed. A partial cell retains its styles, link target/title and shared
  reference definition.
- Enter and Shift+Enter inside retained code insert a code newline; inside a
  retained cell they encode a cell break. Typed pipes and newlines use table
  transport syntax. Markdown paste stays in the cell and preserves its own
  styles without nesting it inside the retained link.
- Link suffixes, including whitespace before titles, remain a single source
  fragment. Existing cell breaks keep their enclosing styles during later typing.

This is MDEditor's editing contract, not a claim that every boundary behavior is
identical to Typora. Source mode retains literal source editing.

## Boundaries and verification

This foundation covers cross-block selections, not arbitrary nested containers,
raw HTML or arbitrary selections wholly inside a raw block. Same-table ranges,
mixed raw/prose multiline cursor events, parked carets inside rewritten raw
fragments, very large math paragraphs and math delimiter collisions need further
work. Existing caret-only raw input paths remain unchanged. Composition and
read-only guards continue to apply; synthetic composition/WebView events do not
prove physical operating-system IME behavior.

Verification and artifact identity are recorded in
[the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
