# 0045: Parsed toolbar format feedback

- Status: Accepted
- Date: 2026-10-12

## Context

Heading/list toolbar feedback read physical-line prefixes. Quoted headings,
Setext headings, list continuation paragraphs and tasks inside quotes could
report ordinary text or inactive list state despite their parsed structure.
This made the toolbar misleading even when the editing command itself worked.

## Decision

Resolve the caret or the selected line's content through the existing syntax
tree. Traverse only leading parsed quote/list markers, then inspect ancestor
heading, code, quote and nearest list-item identity. The nearest item's parsed
task marker determines task feedback; an inner ordinary list does not inherit
the outer item's checkbox. Code continues to suppress prose heading/list state.

Retain the existing inline-style analysis, mixed-state aggregation, 32768-character
selection limit, 512-line block limit and coalesced notifications. Do not iterate
the whole physical line's inline tree to obtain the block context or force a full
document parse. Canonical Markdown remains the only source of feedback.

## Verification status

The independent baseline reproduced 31 failures. Thirty-six added regressions
cover six heading levels across four nested layouts, both Setext levels,
continuation/lazy list content, nearest nested task identity and literal code
suppression. The existing mixed-root-list fixture now contains a blank line:
without that line its second text line is a CommonMark lazy list continuation.

`toolbar-context-check.log` records the original passing format, build, lint and
1429 unit tests. The 2026-10-13 acceptance adds dedicated browser and WebView
feedback flows covering nested headings, Setext, nearest tasks and code.
`multipart-math-check-complete.log`, `multipart-math-browser-complete.log` and
`multipart-math-native-final.log` record 1671 unit tests, 603 Chromium tests and
66 WebView tests on the final frozen frontend; new-process recovery also passes.
The native caret test waits for coalesced statistics after collapsing a verified
source selection. Exact source, caret line and formatting assertions remain.

The selected design audit's browser interface has no available surfaces.
Permission for new audit screenshots remains pending. This functional acceptance
does not accept a visual redesign, reuse earlier screenshots as audit evidence,
or establish full Typora parity.
