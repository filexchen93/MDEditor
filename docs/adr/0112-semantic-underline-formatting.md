# 0112: Semantic underline formatting

Status: Accepted (automated Windows editing and safe HTML; physical input and Word/PDF visual review remain open)

Date: 2026-10-31

## Context

Underline is a common Typora text style but has no direct operation here, and safe HTML removes the standard u tag. Adding only a toolbar wrapper would omit partial selections, continued typing, clear formatting and semantic copying.

## Decision

Represent balanced bare u tags with Lezer inline delimiter nodes. Add an underline style bit to the shared formatting, caret typing, context, rendering and clipboard paths. Preserve u in the existing sanitizer without allowing active attributes. Share Ctrl/Command+U between toolbar/commands and the scoped editor shortcut path; include underline among the common controls. Restrict delimiter isolation comments to actual Markdown style bits. Expand the old toolbar inventory and traverse newly inserted controls explicitly while retaining its original assertions.

## Evidence and limits

3532 units, 144 related and 1525 full browser cases, default Release, six native body and one active-cell save/undo round trip passed. Actual styled/unstyled HTML downloads retain underline and pass the installed Pandoc HTML reader. Fixed 1/10 MiB production benchmarks have no threshold breaches. Twelve original files reconstruct byte-for-byte and 355 other original inputs remain unchanged. First implementation/test assumptions, old toolbar failures and the strict lint correction are preserved in [the review](../UNDERLINE_REVIEW_2026-10-31.md). Word/PDF visual appearance, physical keyboard, system IME/clipboard and whole Typora parity remain open.
