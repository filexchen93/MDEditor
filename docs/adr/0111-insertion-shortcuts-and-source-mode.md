# 0111: Insertion shortcuts and the source-mode default

Status: Accepted (Windows automated input; physical and cross-platform input remain open)

Date: 2026-10-30

## Context

Table and math block insertion already preserve Markdown and history but lack direct shortcuts. The prior default source-mode chord occupies the Windows math chord used by Typora.

## Decision

Add table/math shortcut matching and shared toolbar/command hints. New defaults use Mod-/ for source mode. Preserve all valid saved bindings including Mod-Shift-m; application reservations suppress insertion matching and its hint. Reuse the existing insertion dialog, formatting, composition guards and undo path. Keep existing assertions by explicitly providing the saved legacy binding in two old tests.

## Evidence and limits

3501 units, 171 related and 1512 full browser cases, default Release, six native body operations and one active-cell cancel/typing/save round trip passed. Old UI controls, first candidate failures, the source-reading helper correction and a snapshot preparation error remain recorded in [the review](../INSERTION_SHORTCUTS_REVIEW_2026-10-30.md). Five original files reconstruct byte-for-byte and 360 other original inputs remain unchanged. Physical keyboard, macOS hardware, system IME/clipboard and whole Typora parity remain open.
