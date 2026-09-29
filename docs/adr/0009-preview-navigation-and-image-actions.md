# 0009: Preview scroll mapping and scoped image actions

- Status: Accepted
- Date: 2026-09-28

## Context

The post-release experience work needs bidirectional scrolling between Markdown source and the split preview, and a way to reveal a local image in its folder. Markdown remains canonical; these actions must not gain arbitrary file access or execute document scripts.

## Decision

The split preview uses the existing sanitized semantic export body, with application-generated top-level source line ranges. A render-specific random identifier distinguishes generated wrappers from document-supplied HTML. Sanitization runs before the application adds numeric mapping metadata. Normal HTML, PNG, DOCX and print export do not request this metadata.

The split iframe permits `allow-same-origin` so application code can read block geometry and set scroll position. It does not permit scripts, forms, popups or top navigation; the standalone document CSP continues to prohibit scripts. Application listeners prevent non-fragment link navigation from replacing the document. Mapping changes only scroll offsets; it never changes selection, source, saved revisions or undo history. Source revisions and document IDs gate synchronization while asynchronous rendering is stale. Disabling synchronization preserves an independent preview anchor per document.

Code copy actions are application-owned controls attached to the sanitized preview, with listeners running in the parent application; the iframe remains scriptless. Render-scoped random code identifiers associate parser token text with sanitized elements before the application adds copy metadata. Document-supplied data attributes cannot supply clipboard payloads. Ordinary exports do not request this metadata or receive controls. Hybrid editor widgets derive code content from the current syntax node, reject stale ranges, and never dispatch a document transaction. Preview controls are disposed on refresh and document detach, including their listeners and feedback timers.

Image edits use syntax-derived ranges and compare the original image Markdown before applying an undoable transaction. Editing a reference image description preserves the reference definition. Supplying a replacement URL converts only the selected occurrence to an inline image; shared definitions and other occurrences remain untouched. Importing a replacement copies a new asset with the existing native import path, and never deletes the old file.

The custom `reveal_document_image` command requires an authorized Markdown document. An explicitly supplied workspace root must also be authorized and contain that document. Resolution reuses the bounded supported-image and path-containment checks already used for image previews, including symlink and traversal rejection. Only the resolved image path is passed to the native opener. The renderer receives no general-purpose filesystem reveal permission.

Personal spelling words are local settings, separated by `en-US` and `en-GB`, normalized and bounded to 500 words per language. They overlay each editor's spellchecker without mutating shared bundled dictionaries. Dictionary changes never create Markdown transactions.

## Consequences

Top-level source block mapping is deliberately approximate within long lists, paragraphs, tables and raw HTML blocks. It supports synchronized reading while retaining the original sanitizer and renderer. Geometry is refreshed when preview layout changes, and users can disable synchronization. File reveal inherits the existing image preview limits and cannot reveal remote or embedded image sources.
