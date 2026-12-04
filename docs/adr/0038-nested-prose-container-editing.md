# 0038: Nested prose container editing

- Status: Accepted
- Date: 2026-10-11

## Context

Hybrid Enter delegated list and quote paragraphs to the Markdown source
command. Splitting a link could therefore insert container marks inside its
label and leave only one broken source link. Regular-expression prefixes also
missed interleaved containers such as a quote inside a list. Quote multiline
input continued one paragraph instead of creating separate paragraphs.

## Decision

Read leading list, quote, task and heading marks from the parsed syntax tree.
Exclude those marks from editable inline content, including interleaved
containers, and resolve the actual body before checking code protection.

Generate break text from the innermost list item or quote. Keep outer list
markers as indentation. Enter creates an item in an innermost list or a new
paragraph in an innermost quote; Shift+Enter retains the same container.
Balance styles and links on both sides, preserving destinations and titles.
Multiline typed input uses the same paragraph path, including continuation
lines and inactive text positions. Compose each operation into one undo step,
and keep later typing independently undoable.

Increment contiguous following ordered siblings as the existing Markdown
command does. Stop at an author's numbering gap. Accumulate splits across
multiple carets so new and existing contiguous items do not receive duplicate
numbers; map inactive text positions through changes in marker width.

Empty tasks retain their established exit command. Source mode retains its
literal Markdown command behavior. Read-only, composition and partial metadata
guards remain in place. Resolving a code caret at the end of its content line
uses the preceding syntax node so code never enters inline formatting.

[Typora's official line-break documentation](https://support.typora.io/Line-Break/)
distinguishes Enter paragraphs from Shift+Enter source lines. Its
[Markdown reference](https://support.typora.io/Markdown-Reference/) describes
automatic quote prefixes and nested quotes. The exact container transaction
and numbering policy above is an MDEditor contract, not a claim that all Typora
selection behavior has been reproduced.

## Boundaries and verification

This extends [ADR 0037](0037-literal-block-selection-editing.md). It covers
prose containers, including list-in-quote, quote-in-list, nested quotes/lists,
tasks, ordered continuations, cross-paragraph selections, parked text carets,
and independent prose ranges. Markdown block paste inside nested containers,
nested raw code/table/math adaptation, complex block joins and physical IME
remain follow-up work. Nested quote preview currently shows one border;
distinct level borders and indentation remain visual follow-up work.
Unsupported custom transactions retain the established
source path; this does not prove those cases solved.

Verification checks exact source, independent Markdown structure and link
identity, actual key bindings/input filters, main-caret positions, continued
typing and undo. Browser tests use keyboard and modifier-pointer operations;
native complete modifier events verify WebView handlers, not physical keyboard
or operating-system IME. Final acceptance and artifact evidence are recorded
in [the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
