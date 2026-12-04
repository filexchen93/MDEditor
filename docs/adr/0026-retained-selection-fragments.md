# 0026: Retained selection fragments

Status: Accepted

Date: 2026-10-10

## Context

Replacing a hybrid selection across blocks fell back to source newline insertion. Deleting selected text could leave mismatched style/link marks or change a Setext heading into ordinary prose. The editor must preserve the text on both sides and their formatting while removing selected complete middle blocks.

## Decision

Keep Markdown as the only document state. For selection Enter and unmodified Backspace/Delete in hybrid mode, build an internal state containing balanced paragraph splits at retained prose endpoints. Reuse ADR 0025's style/link rendering and shared-reference rules. Remove the mapped interval between those endpoints, then compose the actual changes into one transaction. Intermediate states and their history are never dispatched or saved.

Selected whole tables, code, math, rules and HTML blocks may be removed between prose endpoints. A wholly selected block can also be removed without a syntax remainder. Partial non-prose endpoints retain the existing syntax-editing command. Protected math and link/image/entity metadata keep the existing guards; parsing must finish within the current budget.

Enter resumes the first list/quote prefix when appropriate. Ordered lists increment the marker; tasks retain the first checkbox and create an unchecked next task. Task nodes also participate in profile-aware math protection. Other paragraphs receive the existing two source line breaks. Source mode and ordinary structural/caret commands keep their existing bindings.

Deletion retains the first heading's level. A retained Setext title becomes an ATX heading when joining following prose, with soft title newlines folded to spaces. Keep each remaining inline style/link independently. Add the existing empty boundary comment only where retained delimiters may conflict; ordinary text joins directly, and removing all visible styled text leaves a truly empty document. Place the caret at the left visible end so subsequent typing can continue its style or link label.

Preserve Unicode offsets, CRLF through explicit CodeMirror Text values, disjoint selection positions and the main selection index. Isolate the edit's history from preceding/following typing; undo restores the original source and selection. Reject overlapping relocated edits. Composing and read-only commands do not perform these edits.

## Consequences

Writers can select through complete rendered blocks, press Enter or delete, then continue writing without manually fixing leftover syntax. Unit evidence includes independent Markdown rendering, source, caret positions, shared definitions and undo. Browser/WebView checks exercise the actual controls and editor key handlers.

This does not establish arbitrary structural endpoint handling, collapsed-caret block joins, direct typing/paste/cut replacement parity, cross-block Shift+Enter, real OS IME or assistive-technology support. Huge mathematical paragraphs retain ADR 0024's conservative fallback. These remain part of the original editing goal, together with output visual QA and release performance.
