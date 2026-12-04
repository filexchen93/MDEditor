# 0120: Platform image shortcuts

Status: Accepted (Windows automated input; macOS platform simulation)

Date: 2026-11-04

## Context

The existing image button imports an image or edits the current reference, but it has no direct shortcut or matching discovery hint. Typora documents Ctrl Shift I on Windows/Linux and Command Control I on macOS.

## Decision

Route these exact platform chords through the existing image button. Share shortcut metadata with the toolbar and command palette. Recognize the macOS combination before the general exclusion of simultaneous Control and Meta. Keep italic, composition, repeat, read-only and modal-input behavior through the existing handlers. Do not add a second image-editing or file-import path.

## Validation

3640 unit tests, 11 new and 129 related browser cases, default Release, three native layout cases and twelve complete BOM/CRLF saved states passed. The earlier test expectation failures and post-build directory collision are retained in the [review](../IMAGE_SHORTCUTS_REVIEW_2026-11-04.md). The two product files reuse the existing image route; 385 other original inputs remain byte-identical. The full browser suite and performance gates were not rerun for this UI shortcut change. Platform simulation does not certify macOS hardware or physical keyboard input; existing-image editing does not certify a native file-picker round trip. Whole Typora parity remains active.
