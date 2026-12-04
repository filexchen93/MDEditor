# ADR 0063: Footnote output order and authoring labels

Date: 2026-10-16

Status: Accepted

Related: [0060](0060-footnote-writing-operations.md),
[0061](0061-footnote-source-navigation.md),
[0062](0062-native-word-footnotes.md)

## Context

The output renderer assigned note numbers while lexing definitions, including
unused ones, but emitted only referenced notes in an ordinary ordered list. This
could produce superscripts 3, 2, 3 beside a two-item list numbered 1, 2. Eagerly
rendering unused note bodies could also activate other notes that had no visible
reference. Neither behavior reflects the actual reading order.

The [Typora reference](https://support.typora.io/Markdown-Reference/#footnotes)
describes arbitrary matching identifiers and inspecting their superscripts while
writing. Keep that useful identity in authoring views. The current hybrid
definition card hides the identifier visually, making several notes difficult to
distinguish. Generated HTML formatting whitespace also creates excess vertical
space when inherited from the source editor.

## Decision

- Register the first case-insensitive definition before lexing its children.
  Keep its tokens, but do not allocate a number or render its body yet. Duplicate
  definitions cannot replace that body, including a nested duplicate.
- Respect the output lexer's link/image-label context, avoiding footnote HTML
  inside link text or image attributes. Add an atomic incremental Lezer node for
  caret labels so the core parser can recognize their outer link/image instead
  of resolving a nested ordinary reference link. Reuse local marker metadata for
  preview, formatting and navigation; enclosing ordinary labels stay literal.
- Allocate consecutive numbers when an actual reference is rendered in the main
  document. Repeated references share that number and retain occurrence-specific
  IDs/backlinks. Emit the final note list in the same order, independently of
  where definitions appear in source. Escaped, code and unresolved markers do not
  allocate numbers.
- After the main body, parse only reachable note bodies. A newly reached note
  joins the queue once; shared and cyclic references reuse its existing entry.
  Finish this bounded queue before creating backlinks. Unreachable bodies do not
  activate other notes or enter the output. HTML cycles have valid link targets
  without recursive expansion; this does not certify nested footnotes in Word.
- Preserve custom identifiers on hybrid reference previews and add a visible
  identifier to each definition card. Keep the existing source-edit activation,
  navigation, return button and accessible group name. Build labels with text
  nodes, hide their duplicate announcement from assistive technology and allow
  long identifiers to wrap. Canonical copying continues to use Markdown source.
- Normalize layout whitespace only inside the rendered note body. Apply compact
  paragraph margins through the existing source-map wrappers. Explicit breaks,
  paragraph boundaries and preformatted code retain their own semantics. Never
  strip or rewrite source whitespace to adjust the display.
- Reuse the existing render-scoped Marked metadata and shared output pipeline.
  The visible authoring label uses its local source range. Do not add whole-text
  scans, a new numbering index, workers or an extra document parse to decoration
  updates. Only visible candidate markers query existing syntax ancestors.

## Verification and limits

Parser regressions cover unused definitions, first-reference order, definitions
before prose, references inside reachable notes, shared and cyclic links,
literal markers, duplicates and rich multi-paragraph content. Browser regression
checks wide/narrow and light/dark cards, geometry, accessibility, canonical copy,
navigation, undo, explicit breaks and exact code spaces. Reading previews and
actual downloaded HTML verify consecutive numbers and valid unique targets after
editing and undo; the DOCX input checks the same generated semantics.

Native regression continues to use actual Pandoc and verifies Word note parts,
images, math, template preservation and unchanged source. Native Word keeps the
per-occurrence policy from ADR 0062. Authoring labels and reading numbers serve
their respective views; no Markdown identifier is renumbered.

Exact gate results, screenshots, package evidence and fingerprints are kept in
the [implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md). Word page
rendering, PDF structure, real system input and release performance remain open
parts of the overall Typora goal.
