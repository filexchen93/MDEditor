# ADR 0062: Native Word footnotes

Date: 2026-10-16

Status: Accepted

Related: [0020](0020-docx-references-and-bounded-conversion.md),
[0060](0060-footnote-writing-operations.md),
[0061](0061-footnote-source-navigation.md)

## Context

The shared HTML renderer produces linked superscripts and a note list. Pandoc's
HTML reader otherwise exports these as ordinary Word text, leaving no native
footnote references. The DOCX copy needs semantic note annotations after shared
sanitization, which intentionally removes arbitrary roles from source HTML.

Actual Pandoc 3.12 conversion also revealed missing part-local image relationships
when a note and the document body use the same image. The note contains an image
reference but its relationship exists only in document.xml.rels. This matches
[Pandoc issue 10228](https://github.com/jgm/pandoc/issues/10228) and the
[3.12 DOCX writer](https://github.com/jgm/pandoc/blob/3.12/src/Text/Pandoc/Writers/Docx.hs).
A successful conversion alone cannot certify an intact note image.

## Decision

- Prepare a private DOCX HTML copy after existing unsafe-element and embedded-image
  checks. Pair generated footnote reference links with their exact generated note
  identifiers. Mark paired links, their note containers and generated return links
  with `doc-noteref`, `doc-endnotes` and `doc-backlink` roles understood by the
  [Pandoc HTML reader](https://github.com/jgm/pandoc/blob/3.12/src/Text/Pandoc/Readers/HTML.hs).
  Reject ambiguous duplicate generated targets before invoking native export.
  Literal, escaped and unresolved Markdown remains ordinary content. Keep shared
  sanitization, canonical Markdown and other export formats unchanged.
- Let Pandoc create native Word note references and note bodies, retaining rich
  paragraphs, Word math, images and links. Each reference occurrence becomes a
  separate native note, including repeated references to one Markdown definition.
  This matches Pandoc's direct Markdown-to-DOCX behavior. Word edits to those
  individual notes do not retain Markdown's shared-definition identity.
- Validate the converted package before a bounded native repair. For each embedded
  image reference in footnotes.xml, keep a valid existing note relationship. If
  missing, copy only the matching image relationship from document.xml.rels,
  requiring an internal `media/` target that exists in the ZIP. Reject unresolved
  references, duplicate IDs, conflicting relationship types and invalid targets.
  Never fetch a resource or replace a conflicting relationship.
- Create or extend only footnotes.xml.rels. Copy all other ZIP entries without
  changing their decompressed content, including notes, document, template styles,
  headers, footers and media. Already complete packages bypass rewriting. Validate
  the repaired package with the existing size and package constraints before it
  can reach the existing atomic destination write. Keep process timeout, sandbox
  and structured-warning policies from ADR 0020.

## Verification and limits

Rust regressions cover existing and missing relationship parts, repeated images,
unchanged package parts, XML escaping, no-op packages, VML/SVG references, missing
media, unsafe targets, ID conflicts, malformed XML and read bounds. Browser
regressions check the actual prepared HTML and preserve literal content, source
and the other HTML export. Native regression uses actual Pandoc, both a persisted
custom reference and default styles, and resolves every note image to the original
embedded bytes. It retains source, template and failure-preservation checks.
Exact results and artifact fingerprints live in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).

OpenXML structure checks do not certify Word or LibreOffice page layout. Page
rendering, pagination, preview numbering, PDF structure, system input and release
performance remain separate work; the overall Typora comparison stays active.
