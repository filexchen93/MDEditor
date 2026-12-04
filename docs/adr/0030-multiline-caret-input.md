# 0030: Multiline literal input at carets

Status: Accepted

Date: 2026-10-11

## Context

ADR 0028 handled multiline selected replacement but required a nonempty selection. A caret inside bold text or a link still received raw multiline source, which could keep marks spanning a paragraph or turn literal punctuation into Markdown structure. Typora-oriented writing needs the same paragraph and style continuity without requiring the writer to select existing text first.

## Decision

Allow hybrid multiline typing when all ranges are collapsed. Keep single-line input, clipboard paste/cut, source mode and composition on their existing paths. Before inserting the first line, confirm that the active multiline carets support the existing prose paragraph splitter. Unsupported raw code, math, table source, metadata and atom interiors retain their source-editing fallback. Capture original styles and links after that bounded parse.

Insert the first line literally at the current carets, then reuse ADR 0028's internal paragraph loop and final composed transaction. Continue the original styles, link destination/title and containers on nonempty lines; preserve parked cursors and their pending styles. Empty lines do not generate empty wrappers, and a trailing blank line ends inherited typing style/link behavior. The whole event has one undo step, separate from subsequent typing.

When a split leaves an equivalent retained link or code span on the right, continue inside its label or code body. Do not create an adjacent duplicate link or colliding backtick fences. Reuse a link only when its source, title and explicit reference identity agree. Resolve the enclosing link when its label contains inline code. Preserve distinct shared reference identities even if they resolve to the same URL.

Materialize shorthand/collapsed references with their original explicit reference label before changing visible label text. Preserve their shared definitions verbatim. Inherit a link only from positions within its raw label; a caret before or after the outer link remains outside its target.

Test Markdown fixtures must be initialized in source mode before restoring their intended layout. Scope mode checks to the active editor. Long virtualized fixtures retain their original full-document statistics or real clipboard checks rather than pretending all source rows are mounted. A writing flow uses the actual Enter command for a new paragraph and verifies its history separately from composition.

## Consequences

State tests compare independently rendered Markdown, exact source, caret mapping, reference definitions, containers, empty/pending cursors, CRLF, undo and protected source fallback. Browser flows verify actual text insertion, toolbar activity and undo without a selection. A native WebView flow establishes and verifies a source position, collapses it to a caret, confirms that no selection remains, then types multiline linked code through the driver.

This does not prove real OS IME, arbitrary structural selection endpoints, mixed raw-source/prose multiline lanes, cross-block Shift+Enter, collapsed block joins, rich partial copy, very large multiline events, font/output quality or release performance. The full Typora goal remains active.
