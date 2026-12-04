# 0107: Discoverable writing shortcuts with exact chord search

Status: Accepted (writing shortcuts and exact chord search; physical input remains open)

Date: 2026-10-30

## Context

Inline code, code fences and quotes have existing formatting transactions but lack application shortcuts and matching hints. Adding a code-fence hint exposes a command-search ambiguity: a query for Ctrl B can match the letter B in codeBlock when a different chord supplies Ctrl.

## Decision

Offer Ctrl/Command Shift Backquote for inline code and Shift K for code fences. Quotes use Control Shift Q on Windows/Linux and Command Option Q on macOS, avoiding the system logout chord Command Shift Q. Route eligible editor and toolbar keyboard events through the existing toolbar controls, preserving disabled state, active-document selection and formatting/history behavior. Ignore dialogs and unrelated controls. Consume repeats without formatting again; protect composing and processed IME keys without cancelling composition. Keep existing configurable application shortcuts, including mode switching, intact.

Share the labels between the toolbar and command palette. A complete modifier/key query compares the full chord with actual shortcut metadata; ordinary multilingual and partial queries retain the original substring search, order and unavailable actions. These choices follow familiar Windows/Linux writing chords and use platform-specific quote metadata. macOS code fences retain Command Shift K to avoid conflict with configurable copy Markdown. See the primary Typora and Apple references in the review.

## Required evidence

Keep all existing assertions. Compare exact final tests against the old UI and new candidate; verify source reconstruction of the three edited UI files and unchanged unowned inputs. Check selected and caret input, table-cell partial/backward selection, undo/redo, repeat and IME boundaries, modal isolation, exact shortcut queries and narrow hints. Preserve failed expectations and verify existing style-boundary serialization independently through old toolbar buttons.

Require complete project checks, related and full browser regression, default Release and actual WebView keyboard/selection/real BOM-CRLF save-byte checks. Inspect native images and audit owned processes/ports before sealing evidence. Physical keyboard, IME, screen readers and OS clipboard remain separate requirements; whole Typora parity remains active.

## Result

Passed 3412 unit tests, 92 related and 1445 full browser tests, default Release, nine native format actions and two table selections with exact BOM/CRLF save bytes. Four native images inspected; owned-process and port audit passed. Two browser cases emulate macOS at wide/narrow widths; physical macOS behavior remains unverified. Final tests were also run unchanged against the old implementation; all prior test assertions remain intact. See [the review](../WRITING_SHORTCUTS_REVIEW_2026-10-30.md) for retained failures, source reconstruction and remaining parity gaps.
