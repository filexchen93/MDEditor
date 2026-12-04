# 0093: Shared code languages and bounded presentation

- Status: Accepted
- Date: 2026-10-27

## Context

The language picker offered more languages than the editor could highlight.
Reading and exported HTML kept code as plain text. Independent language tables
would make editing, reading and export disagree. Embedded Markdown grammar also
exposes nodes named Image, Link, Table and Paragraph, which source editing must
never mistake for document structure inside a code fence.

## Decision

Add a framework-independent `@mdeditor/code-syntax` package. Editor core and the
Markdown renderer depend on it; it does not depend on React, editor-core or the
application. Reuse CodeMirror/Lezer grammars, one explicit alias registry and
application-owned token classes. The picker consumes the same canonical choices.
Unknown identifiers and explicit text stay plain, with no language autodetection
or runtime network loading. Mermaid and math keep their existing profile gates.

Use separate language data and code-only style tags for embedded Markdown. Its
tokens can be colored without activating the outer document's Markdown keymap.
Canonical Markdown editing queries use `resolve`, not `resolveInner`, so embedded
programming-language overlays cannot become document images, links, tables,
formulas or list items. The ordinary editor's document syntax remains unchanged.

The HTML renderer first sanitizes the derived body, then decorates only code
elements identified by its own renderer callback. It builds fixed-class spans
with DOM text nodes, preserving their existing text and source-copy metadata.
It never parses generated highlight HTML or writes a document transaction.
Raw authored HTML is not opted into code highlighting by a class name.

Bound synchronous reading/export work by source characters, blocks, token spans
and a cooperative parse deadline. Parser `advance` steps and completed DOM work
are charged to the budget; one synchronous step may overrun it. A failure or
exhausted budget leaves the entire block as text. Editing retains CodeMirror's
incremental, viewport-driven parsing. Neither path changes canonical source.

Styled HTML and print use static paper/dark token colors; unstyled HTML shares
the inert semantic body and continues to contain no presentation stylesheet.

## Validation and limits

Keep existing source-fidelity, safety, history and visual assertions. Record
intentional code-color baseline changes only after inspecting the actual images.
Preserve failed candidates, test preparation failures and dependency compatibility
decisions separately from product failures. A parser microbenchmark does not
establish application input P95, native memory or physical system IME acceptance.

This extends ADRs 0002 and 0006 while preserving canonical Markdown in ADR 0001.
Whole-product Typora parity and the remaining native/output acceptance stay open.

The accepted build passes 3070 units, 79 focused and 1276 full browser cases,
including unchanged original visual baselines, and an isolated default-feature
Release compilation. Six automated Chromium screenshots are inspected.
See [review](../CODE_HIGHLIGHTING_REVIEW_2026-10-27.md) for failed candidates,
cooperative-budget limits and unaccepted native/physical-input evidence.
