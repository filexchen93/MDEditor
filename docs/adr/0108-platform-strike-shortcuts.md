# 0108: Platform strike shortcuts and distinct macOS Control search

Status: Accepted (shortcut and query behavior; physical input remains open)

Date: 2026-10-30

## Context

The existing strike format lacks a shortcut. Typora uses Alt Shift 5 on Windows/Linux and Control Shift Backquote on macOS. The latter differs from Command Shift Backquote for inline code, while the existing complete-query parser treats Control and Command as aliases.

## Decision

Add platform-specific strike matching and metadata to the existing writing router and toolbar. Preserve all existing format/history/file operations. On Apple platforms, complete chord signatures distinguish literal Control from Command; a Ctrl/⌘ label denotes the platform primary modifier. Retain non-Apple aliases and ordinary command text search. Keep dialog, repeat and composing guards and preserve prior tests.

## Result

3431 unit tests, 107 related and 1460 full browser cases, default Release, twelve native writing actions and two table selections passed. Exact negative controls, three-file source reconstruction and actual BOM/CRLF save-byte checks are retained. Four native images inspected; process/port audit passed. Mac behavior uses platform emulation, not physical macOS acceptance. Wider Typora parity and historical clipboard/input gaps remain active. See [the review](../STRIKE_SHORTCUTS_REVIEW_2026-10-30.md).
