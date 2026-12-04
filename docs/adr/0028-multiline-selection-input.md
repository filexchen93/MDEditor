# 0028: Multiline literal selection input

Status: Accepted

Date: 2026-10-11

## Context

ADR 0027 handled single-line selection typing but deliberately left multiline input on the existing raw replacement path. An independent rendering baseline showed the left formatted link's text becoming part of the right link, with invalid strong marks. A single input containing line breaks needs the same structural care as interactive paragraph splitting, without adding separate undo entries for internal steps.

## Decision

In hybrid mode, interpret literal replacement lines as paragraph continuation. The first line reuses balanced selection replacement. Subsequent lines reuse the paragraph splitter in undispatched states, then insert literal text using the original input style and link target. Compose all changes into one transaction and isolate its history from later typing. Source mode keeps exact source insertion, and clipboard paste keeps ADR 0027's independent Markdown contract.

Render each nonempty line with the existing neutral-character renderer, preserving punctuation, Unicode and inline code. Restore the original link destination/title or explicit shared reference separately for each nonempty continuation line; preserve reference definitions. Keep heading structure on the first retained line, then continue ordinary prose. Never create empty style or link wrappers for empty input lines. A terminal empty line has a plain typing intent and does not carry the previous link into subsequent input.

Extend the paragraph splitter with explicit internal options for active cursor IDs and container continuation. Inactive cursors participate in selection mapping through rewritten prose but receive no break. Active list/quote/task cursors resume their container prefix; ordered markers increment, the existing task keeps its state and new tasks are unchecked. These generated prefixes are raw structural text, while the writer's text remains literal. Existing paragraph commands and balanced deletion keep their prior behavior when the options are absent.

Keep all selections in order and retain the main selection when input ranges have different line counts. Capture inactive cursors' typing intents before a paragraph transaction clears them, including empty payloads that have not yet materialized their style in source. Carry the final literal insertion's effects into the real transaction; do not require an optional typing state field in a caller's configured Markdown state. Carry the last nonempty line's style intent for later typing. Preserve configured CRLF serialization and restore original source and reverse selection with one undo. Composition candidates, read-only documents, protected math and partial structural endpoints retain their existing guards.

When a whole heading's visible text is selected, balanced deletion may leave no fragment carrying the level. Restore its first-line heading marker after confirming the updated syntax tree within the existing parse budget, and map carets after the inserted marker. Setext headings may become equivalent ATX headings. A leading replacement newline can leave an empty heading before ordinary prose. Selecting the ATX source marker itself does not trigger restoration. This also fixes the corresponding single-line visible-text replacement.

## Consequences

State tests compare independent Markdown rendering and exact source, cursor mapping, CRLF and history. Browser tests use actual editor keyboard insertion of multiline text, followed by ordinary typing and undo, across table previews and links, whole inline code, tasks, headings and terminal empty lines. A native WebView flow separately exercises driver input and continuation through the actual input handler. Verification results and retained screenshots belong in the implementation log.

Test fixtures that intend raw Markdown must establish it in source mode and verify its exact value before restoring their target layout. Hybrid literal input must not silently serve as a raw-source test initializer. Native modifier shortcuts use complete keyboard events because the installed driver omits modifier fields; driver text input still exercises the actual editor input handler. These checks do not establish physical keyboard or OS IME behavior.

This does not establish arbitrary structural endpoints, cross-block Shift+Enter, collapsed block joins, balanced rich copy fragments or real OS IME. Very long multiline input, large mathematical paragraphs, font fallback, output visual quality and release performance still require their own evidence. The overall Typora objective remains active.
