# ADR 0015: Portable image dimensions and alignment

- Status: Accepted
- Date: 2026-10-01

## Decision

The image dialog can set a width of 1–10000 pixels or 1–100 percent, or clear the width to use the original size. Images scale proportionally and remain bounded by the available page width. Images in their own paragraph can follow the text alignment or explicitly align left, center, or right. Inline images can change width without introducing a block into their surrounding prose.

Presentation is stored in the Markdown document as a quoted HTML `img` with a `width` attribute. Explicit alignment uses a single-image `p align` wrapper. There is no separate presentation database. Changing only the description or address of an ordinary Markdown image retains the previous Markdown editing behavior. Adding presentation to a shared reference detaches only that image, preserves its resolved title, and tells the user that this occurrence will no longer follow the shared address. Combining this operation with a shared-definition edit is rejected.

The edit replaces only the selected image range and uses an isolated undo transaction. HTML attribute escaping preserves descriptions, addresses and titles. A first-line image followed immediately by Markdown receives a blank separator when converted, so the new HTML block does not absorb the following Markdown paragraph. Existing document line endings are retained.

## Rendering and file operations

A small quoted-attribute image grammar is shared by the editor's image target discovery and presentation controls. It accepts `src`, `alt`, `title`, `width`, and `height`, and the single-image alignment wrapper. Other HTML continues through the previous inert/source path. No arbitrary inline CSS, event handler, or new URL authority is enabled. The parser also supports large embedded image addresses without expanding strings into character arrays or using a nested full-image regular expression.

Hybrid rendering uses the existing authorized image resolver. Split preview and exports use the same sanitized HTML pipeline: only bounded image dimensions survive, dimension attributes on other elements are removed, and unsafe image sources and handlers remain blocked. Clearing presentation keeps an editable HTML image; undo restores the exact previous Markdown representation.

Native workspace image inspection, relocation, consolidation, and document link relocation recognize quoted, single-line HTML image sources in addition to Markdown images. Rewrites touch the source attribute's byte range only and keep the existing fingerprint checks and rollback behavior. Scanning excludes attributes that merely contain example markup, inline/fenced code, escaped tags and HTML comments, including multi-line comments. Generated image markup stays on one line, including aligned images. This does not claim a complete general-purpose HTML parser for arbitrary multiline HTML attributes.

## Verification

Core tests cover inline/standalone images, shared-reference detachment, titles, Unicode, CRLF, large embedded sources, repeated edits, entity decoding, invalid dimensions, unsupported HTML and stale edits. Browser checks exercise actual geometry, saved source, preview/export attributes, single-step undo/redo, narrow layouts and accessibility. Native file tests move both an image and its containing Markdown document while verifying surrounding bytes, ignored examples and the updated image path. Real WebView save/recovery verification is recorded in the implementation log.
