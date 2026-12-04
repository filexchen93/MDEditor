# 0074: Explicit hard line break from the writing toolbar

Status: Proposed (2026-10-18; implementation, feature output and browser checks passed; full native gate 101/103, OS clipboard access acceptance remains incomplete)

## Context

The fresh five-step baseline has no hard-break action in the Insert group or
command search. Existing Shift+Enter inserts a soft source newline; the default
reading and actual HTML output collapse it. Typora documents an explicit portable
hard break separately from its soft-line-break preference in its
[whitespace guide](https://support.typora.io/Line-Break/).

## Decision

Add a discoverable Hard line break action to the existing Insert group and command
palette, with Chinese and English search terms. Keep Shift+Enter and both reading
preferences unchanged. Do not invent a conflicting keyboard shortcut.

Use canonical Markdown local transactions, existing semantic selection deletion
and inline-style balancing. Preserve headings and table rows using an inline
`<br>`; continue prose, list and quote source lines within the original container.
Within prose use two trailing spaces and a newline, one standard hard-break token
under either soft-line policy. It leaves no literal backslash at an unfinished
paragraph end; once the user continues, the break is retained without doubling.
At the paragraph's leading edge use a backslash newline so the first line is not
treated as blank indentation. Upgrade an existing soft boundary instead of
creating an empty paragraph. Empty retained paragraphs get an explicit break block.
Literal code, math, metadata, URLs and syntax markers are
protected. Context availability must agree across toolbar, search and execution.
Insert and subsequent typing have separate undo steps; preserve CRLF, Unicode,
selection direction through undo and multiple carets.

Real heading break tags contribute whitespace to the outline and canonical slug;
inline code and escaped tags retain their literal meaning. Keep unique legacy
fragment aliases and prioritize canonical targets when aliases would collide.
The history-only `select.literal-result` acknowledgement preserves unchanged
typing intentions; genuine user selections continue to clear them.

## Validation

Capture and inspect all five steps again after the change. Cover styled text,
links, headings, lists, quotes, table cell input and navigation, reversed and
multiple selections, read-only and composition guards, narrow menus and keyboard
access. Verify real downloads and actual native PDF/DOCX line breaks. Preserve
all previous archives and retain the known system clipboard access failure as a
separate unresolved native gate; do not relax or skip those assertions.

The implementation passed 89 unit files / 2725 tests, 28 hard-break browser cases,
29 cases including the updated complete-menu contract, and all 990 browser cases.
The final native run `run-vKgxOL` passed 101/103 in 12m 20.7s, including actual
PDF/Pandoc DOCX hard breaks in prose, quotes and headings under either soft policy.
The remaining two failures are OS clipboard text matches; interface, selection
and history checks passed. A no-content post-run Windows probe returned
OpenClipboard error 5; permissions were unchanged. This stage has no Rust product
changes and does not repeat the prior Rust gate.

See the [five-step audit](../HARD_BREAK_USABILITY_AUDIT_2026-10-18.md) and its
independent source/build fingerprints, eight inspected output pages and evidence
index. Overall Typora work remains active.
