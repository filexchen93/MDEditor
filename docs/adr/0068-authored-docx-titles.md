# ADR 0068: Preserve authored DOCX titles

Date: 2026-10-17

Status: Accepted

Related: [0062](0062-native-word-footnotes.md),
[0066](0066-portable-mermaid-svg-labels.md),
[0067](0067-portable-diagram-colors-and-export-layout.md)

## Context

The shared standalone HTML document uses its browser `title` to identify the
current file. An unsaved document receives the UI label `未命名`; a saved document
receives its filename. This text is absent from the authored Markdown body.
Passing the HTML head to Pandoc also made it a Word `Title` paragraph, before the
user's own headings. Actual Word page inspection and the application/Pandoc DOCX
package confirm the added paragraph.

Typora describes [export metadata](https://support.typora.io/YAML/) separately
from body content. Pandoc documents that
[title metadata can produce a title block](https://pandoc.org/MANUAL.html#metadata-variables).
Neither reference alone proves Typora's exact behavior for this synthetic
filename case. Our rule follows the canonical Markdown boundary and the observed
unwanted Word paragraph.

## Decision

- Remove head `title` elements from the private DOCX conversion copy after
  shared sanitization. Keep filename-based output naming. The public HTML head,
  print/PDF identity and editor tab label retain their current roles.
- Preserve all body content, including a heading literally named `未命名`,
  repeated H1 headings, escaped Markdown and documents without any headings.
  Do not deduplicate headings or manufacture a cover/title paragraph.
- Keep the existing image restrictions, native footnote preparation, style
  removal and Pandoc/template validation unchanged. Do not edit the canonical
  source, selection or undo history to implement export behavior.
- This resolves synthetic filename titles. Explicit bibliographic metadata,
  YAML interpretation, cover-page controls and custom Word title styles remain
  separate design work; do not silently interpret or discard source metadata.

## Verification

Inspect actual application export bytes for unsaved, saved Unicode filenames,
repeated authored H1 and heading-free text. The private DOCX copy must have no
head title and the same authored body as public unstyled HTML. The public HTML
title and suggested filenames must remain intact; source text stays exact.

Verify actual application/Pandoc DOCX packages contain no synthetic `Title`
paragraphs. Keep the native default/reference, note/math/image and unchanged
seven-chart long-corpus checks. Include an authored `未命名` heading and a
heading-free Unicode sample, then inspect every native Word page. Final counts,
hashes, failures and remaining pagination findings belong in the implementation
record and evidence index.
