# 0025: Paragraph breaks and block navigation

Status: Accepted

Date: 2026-10-10

## Context

Hybrid Enter inserted a single source line break in ordinary prose. Writers also had difficulty creating text before or after a table and moving from cells into neighbouring paragraphs. Backward textarea selections lost their direction when applying formatting.

Typora's official [line-break documentation](https://support.typora.io/Line-Break/) distinguishes Enter paragraphs from Shift+Enter line breaks. Its [table editing documentation](https://support.typora.io/Table-Editing/) describes Ctrl/Command+Enter inserting a row below. These writing conventions inform this change; exact Typora arrow behaviour is not claimed.

## Decision

Keep Markdown as the only document content. Install the paragraph Enter binding only in hybrid mode. Ordinary prose and headings receive two source line breaks; Shift+Enter retains a single line break. Existing list, quote and code commands keep their structural behaviour. Protected math, link destinations/titles, images and unsupported selections fall back to existing commands. Incomplete parsing also falls back within the existing time budget.

Split bold, italic, strike and inline-code runs into balanced Markdown around the paragraph break. Reuse the local renderer and its undispatched neutral scaffold, composing only the real result into the document. Keep mapped UTF-16 caret positions, CRLF serialization, main selection index and an independent undo group. A structural break clears pending typing intent.

Keep both destinations when splitting link-label text. Inline links retain their destination/title suffix. Collapsed and shortcut references become explicit references to the existing shared definition; the definition is not rewritten. At visible label boundaries, move outside the complete link rather than produce an empty link. The caret precedes the new right-hand link so subsequent ordinary typing remains ordinary prose.

For Setext headings, move the underline with the retained left title; the right text becomes body prose. This also applies to multiline titles. At visible heading edges, preserve the complete heading, including closing ATX marks or the Setext underline. Removing the whole visible Setext title also removes its underline. Source-marker whitespace is considered when identifying visible edges.

Offer explicit paragraph controls before and after a table. Insert only missing separators, reusing an existing blank writing position. At a document edge use two line breaks; between existing blocks use four to keep a new paragraph separate from both neighbours. A nested table exits its complete containing list/quote block. Read-only documents may navigate existing positions but cannot create new text.

Retain native textarea selection direction. Shift+Enter inserts a cell line break through the existing `<br>` transport. Ctrl/Command+Enter inserts the next row through the existing table command and isolates undo. Unmodified Up/Down retain the column when crossing cell visual boundaries; wrapped lines keep native movement. A temporary computed-style mirror measures the visual line for an interior collapsed caret and is removed immediately. Selected, modified or composing keys are not intercepted by this navigation.

At table boundaries, enter neighbouring prose, code/math content or another table cell; at a document edge create a paragraph. Focused block previews also support Up/Down into neighbouring content. Expose keyboard instructions through accessible descriptions. Navigation uses syntax-derived ranges, preserves source, and falls back when a complete block cannot be established.

## Consequences

Paragraph creation, cell line breaks, row insertion and leaving a table become direct writing actions with local undo. No preview DOM becomes document state and no placeholder is saved. Unit checks compare independent Markdown rendering, source, selections and undo; Chromium and native WebView flows check actual keys, controls, source and screenshots.

This decision does not complete arbitrary selections spanning structural blocks, raw HTML content mapping, real OS IME validation, assistive-technology testing, bounded huge-math scanning, output visual QA or release performance. Synthetic composition checks establish only event-handler guards. Adjacent-block parsing is bounded; large math paragraphs retain the existing conservative behaviour.
