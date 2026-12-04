# 0117: Explicit task status commands

Date: 2026-11-04.

Status: accepted for the recorded task-status scenarios.

## Context

Task-list formatting converts list structure. It must remain separate from changing an existing checkbox's completion state. A checkbox widget alone also leaves source editing and command search without a convenient status operation. Typora documents a separate Task Status menu.

## Decision

Add taskComplete and taskIncomplete to the shared formatting command path. Identify parsed TaskMarker nodes in the current task or selected lines. Deduplicate markers across selections and replace only their single status character. Preserve an existing uppercase X when already checked, all other source bytes, selection positions and the main selection. Each change is one isolated undo transaction.

Expose operation availability through the formatting context and use it consistently in the toolbar and command palette. Keep taskList conversion unchanged. Reject read-only and unavailable targets. Do not infer task markers from literal source regex matches when parsing is unavailable. Bound parsing and large selected-line traversal; these bounds are documented rather than claiming unlimited bulk support.

## Evidence and limits

The first candidate passed 3603 unit tests, 163 related browser cases and a focused 21-case run. Supplemental nested-range controls then found that selecting a child task could also modify its unselected parent. Its full run was aborted, and the native waiter never started the application. The correction prefers markers on the selected line and resolves continuation text after container prefixes. It passes 18 task unit cases and four supplemental nested controls; six permanent browser controls change from failing against the previous frontend to passing against the correction. Renewed complete gates and native saves remain pending.

Three earlier explicit search flows verified both commands and independent undo in source, hybrid and split modes. Six earlier formula-literal probes passed. The first related gate's two disabled-count failures and earlier discovery/preparation failures remain in the evidence record. The updated palette test identifies all four disabled list commands and retains original navigation and text assertions.

See [the review](../TASK_STATUS_REVIEW_2026-11-04.md) for acceptance state and preserved failures. The final complete browser run passes all 1577 cases. Default Release native work passes 24 full-byte saves and original restoration across three modes, plus two supplemental saves verifying scrolled narrow-menu geometry and settled split-preview checkbox states. Nine primary and two supplemental native images were actually inspected; early narrow and split screenshots have explicit timing limits. This decision does not establish overall Typora parity or physical-input performance.

The corrected candidate passes 3607 unit tests and 169 related browser cases, including 27 task and palette cases. Its default Release build and production-performance gates pass. Three browser images have been inspected at wide/narrow menu widths and after the child-only operation.

The earlier corrected complete browser run records 1576 passes and one stale action-count expectation (32 instead of the new 34). Updating that count and explicitly checking the two new command identities preserves overflow, duplicate, menu and accessibility assertions; the four-width case passes. The new complete run then passes. Only that E2E file changed, with all other 384 selected inputs, frontend and binary identities preserved, so existing unit/build/performance evidence is reused explicitly rather than reported as a new execution.
