# 0049: Toolbar command availability

- Status: Accepted
- Date: 2026-10-14

## Context

The paragraph disclosure advertised its read-only state through ARIA, but still
opened on pointer and keyboard activation. Toolbar arrows also included that
disabled summary, and read-only roving focus always left the outline as the tab
stop. Table structure actions remained enabled outside a supported table and at
row or column boundaries where the command could not run.

## Decision

Disabled disclosures reject pointer, Enter, Space and vertical-arrow activation.
Toolbar arrows skip disabled buttons and summaries, while retaining the focused
outline or More control as the single tab stop. Read-only users can still use the
outline and writing view controls. Menus close when their editing target becomes
unavailable, and focus leaves a newly disabled menu when necessary.

Table feedback and edits share the parsed table target and command eligibility
rules. Feedback reads only the header, delimiter and current row, using parsed
table extent for body-row counts; caret movement does not deserialize every body
row. Commands retain full canonical table validation before mutation. The menu
is unavailable outside a table, on a nonempty main selection or in a read-only
document. Per-command row/column limits disable impossible moves and deletions.
The menu hint explains how to activate table editing.

Markdown remains the sole document state. Table mutations preserve container
prefixes and continue to use one undoable transaction.

## Validation

Three independent browser baseline cases reproduce the defects. Eighteen new
core cases verify actual command transactions against availability, including
root/quote/list targets, header and body boundaries, a sole column, nonempty
selection, code, read-only state and the formatting line budget. Browser cases
cover pointer/keyboard activation and real cell selection, operation and undo in
Source and Hybrid modes. Native tests cover a real read-only file and quoted
table preview cells. Final acceptance: formatting, build and lint passed; the isolated full
unit suite passed 2004 cases in 70 files, fixed-build Chromium passed
728 cases, native Edge WebView passed 78 cases, and both fresh-process
restart phases passed. The production benchmark reported no threshold
breaches (10 MiB input-to-paint P95: 87.0 ms).
Logs and early failures are recorded in the implementation ledger.

No new design-audit screenshots are part of this functional change. This does
not establish visual parity or complete the broader Typora goal.
