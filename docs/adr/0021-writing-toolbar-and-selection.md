# ADR 0021: Writing toolbar and selection semantics

Status: Accepted

Date: 2026-10-02

## Context

The toolbar presented a flat list of unrelated commands, lacked current-format feedback, and moved heading buttons into overflow at narrow widths. Block-format transactions replaced whole lines and selected their full contents, making a subsequent keystroke overwrite the paragraph. Formatting a whole block could wrap its structural Markdown marks. Table-cell event handling also prevented application shortcuts.

## Decision

Keep the existing theme and canonical Markdown state. Extract the toolbar and command model into UI modules. Pin a paragraph/heading disclosure, expose six heading levels plus paragraph text, and retain adaptive quick commands with grouped overflow. Each command has a single rendering; menu and primary-toolbar focus patterns include summaries and retain a Tab entry at every width.

Derive active/mixed formatting from editor state. An editor-local tracker coalesces updates, suppresses duplicate context notifications and disconnects when tabs switch. Rebind formatting, outline and statistics observers when the editor is recreated, including a same-document disk reload. Feedback analysis bounds selected inline text and selected lines; it never rebuilds the entire document or becomes a second source of text state.

Transform block prefixes through local changes, mapping the caret and selection direction. An empty line becomes an editable heading, quote or list prefix. Text-style block operations partition editable content and retain heading/list marks, table separators/pipes, blank lines and code fences. Complete existing inline marks are kept together when nesting another style. Existing undo history remains the document history.

Pointer commands preserve editor focus before applying an operation; keyboard activation still uses normal button focus. Application shortcut handling runs before table-cell local key handling, while composition and local editing/navigation retain their own rules. Resize measurement is deferred to an animation frame to avoid a ResizeObserver write loop.

## Consequences

Common edits no longer require rebuilding a lost selection or guessing the current heading level. Toolbar feedback and menu navigation are testable in Chromium and in the native WebView. The toolbar is a separate component with an explicit state/action contract rather than additional shell markup.

Bounded feedback can report a mixed state for a very large selection without determining each character's style. This work does not claim complete Typora parity, real OS IME validation, or full assistive-technology certification. Link editing, table-size insertion, complex partial-format boundaries and remaining cross-block editing details continue under the editing-usability objective.
