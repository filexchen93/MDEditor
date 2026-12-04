# 0109: List shortcuts with application-binding precedence

Status: Accepted (list routing and consistent hints; physical input remains open)

Date: 2026-10-30

## Context

List formatting is available through buttons but lacks direct chords. Typora's macOS ordered-list chord Command Option O overlaps an application shortcut users can configure here. Option also changes letter glyphs, so a logical-letter-only matcher can fail to execute an assigned application action.

## Decision

Use Control Shift brackets on Windows/Linux and Command Option O/U on macOS through existing format controls. Let configured application chords reserve the key; share that availability with toolbar hints and command search. Restore list routing and hints when the reservation is released. Normalize only Mac Command Option non-ASCII/dead-key events with a valid physical letter code, preserving ordinary logical letters and Windows AltGr behavior. Keep existing format/history/file operations and composing/repeat/dialog guards.

## Result

3456 unit cases, 126 related and 1479 full browser cases, default Release, eighteen native format actions and two table regressions passed. Exact final negative controls, six-file source reconstruction, the explicit old bracket-test migration, three locator corrections and actual BOM/CRLF save-byte checks remain available. Four native images inspected and scoped process/port audit passed. macOS uses platform simulation; physical input, historical clipboard issues and whole Typora parity remain open. See [the review](../LIST_SHORTCUTS_REVIEW_2026-10-30.md).
