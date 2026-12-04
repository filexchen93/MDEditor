# ADR 0083: Focus writing-dialog inputs and identify invalid fields

Date: 2026-10-22

Status: Accepted

## Context

Link, footnote and diagram dialogs explicitly focus their input, but table
insertion only opens its modal. Keyboard users lack a direct entry to the
dimension fields. Invalid table submissions
show a message without returning focus to the offending value. Link validation
marks the address invalid even when the missing value is the label.

Twelve new browser cases reproduce ten failures in the previous build; the two
existing cancellation behaviors pass. This is functional runtime evidence. The
desktop screenshot audit initially could not start because browser connectors
were unavailable and Windows app launch approval timed out. Chrome later
connected; eight current screenshots and their DOM/focus states were inspected.

## Decision

- Focus and select the table's column count on modal mount. Preserve native
  number inputs, size constraints, presets and the current table preview.
- On invalid submission, focus/select the first invalid dimension and associate
  the error with that field. After a submitted invalid size, recompute markers
  from current values so an unresolved second field keeps its feedback.
- Track link label/address validation separately. Only the actual invalid field
  receives its error description and invalid marker. General callback errors
  remain dialog errors; editing input keeps the existing feedback reset behavior.
- Keep all source edits in the existing insertion callbacks. Cancel, focus
  restoration, source fidelity and undo behavior remain part of acceptance.

## Verification and limits

The full project check passes 94 files / 2846 unit tests. All twelve browser cases
pass on the new build: narrow/wide command and toolbar entry, source/hybrid modes,
keyboard insertion, invalid/empty/fractional sizes, field descriptions, unchanged
source on cancel and separate typing/undo. The test source is identical across
the controlled before/after runs. A fixed build records 271 source inputs and
162 frontend files. The full browser run passes 1059 cases without failures,
skips or flaky results; its actual exit code is 0. Every phase writes its own
completion record. Eight current Chrome screenshots cover entry, validation,
insertion and continued writing with toolbar undo/redo; the small ten-line
fixture matches exactly.

An isolated default-feature native Release builds successfully without WebDriver
or an installer and preserves the frozen frontend bytes. Native window capture
is rejected as black; activation fails again after rebinding. This proves a
compiler result, not native visual or foreground acceptance. The Chrome preview
serves the exact frozen index bytes and remains available for review.

This change does not establish native visual, screen-reader, physical IME,
native clipboard or performance acceptance. The overflow menu still buries
common insertion actions below several secondary groups; prioritize that next.
It adds no grammar, file format,
dependency or native permission. See the
[review](../WRITING_DIALOG_INPUT_REVIEW_2026-10-22.md).
