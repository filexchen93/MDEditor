# 0031: Retained selection line breaks

Status: Accepted

Date: 2026-10-11

## Context

Hybrid Shift+Enter used CodeMirror's ordinary newline command. Across blocks it could remove selected source while leaving the retained styles or links unbalanced. The existing ADR 0026 transaction balanced those ends for paragraph replacement and deletion, but did not handle a single source line break. [Typora's official whitespace documentation](https://support.typora.io/Line-Break/) distinguishes Enter's new paragraph from Shift+Enter's single line break and from explicit Markdown hard breaks.

## Decision

Extend retained-end editing with a line kind. Reuse bounded parsing and the existing internal style/link endpoint splitter, then replace the selected mapped interval with one source newline instead of a new paragraph. Keep each retained style, link destination/title and explicit shared-reference identity independently. Selected complete intervening tables, code, math and HTML blocks are removed; metadata and partial raw structural endpoints retain their existing source command.

Continue the first container without creating another item: quotes repeat their prefix, list markers become indentation, ordered lists keep their first number and tasks keep their first checkbox without creating a second checkbox. Compute continuation indentation from the marker's source columns and exclude the task marker. Retained ATX and Setext heading metadata remains with the left heading.

Ordinary caret and within-paragraph selection lanes keep CodeMirror's existing newline/indent command. Include their anchor/head positions as inactive positions in the endpoint formatter so semantic positions survive retained-source reconstruction. Do not rely solely on a ChangeSet map through a replaced style/link run. Map those lanes through the balanced edit, execute their ordinary command in an internal state, then compose both stages into one dispatched transaction with the original main cursor.

Keep within-paragraph-only and source-mode behavior unchanged. Read-only state does not change; the Shift key handler rejects active view composition. Isolate a cross-block line replacement from previous and subsequent typing. Undo restores the original source and selection. No intermediate state or history is dispatched or persisted.

## Consequences

Writers can select through complete blocks, press Shift+Enter and continue typing without repairing the retained Markdown marks or link targets. Tests exercise the actual hybrid Shift binding, independently rendered Markdown, exact source, containers, reference definitions, reverse/multiple/mixed selections, parked positions within retained styles, Unicode, CRLF and separate undo steps. Browser flows use actual key presses. Native flows exercise complete WebView keyboard events because the installed driver omits modifier fields; they do not establish physical keyboard or real OS IME support.

This preserves the existing single source newline convention; it does not add an export whitespace setting or turn every soft break into an explicit Markdown hard break. Arbitrary structural endpoint editing, collapsed block joins, rich partial copy, real OS IME, mixed multiline-input lanes, very large events/math, output visual quality and release performance remain part of the full Typora goal.
