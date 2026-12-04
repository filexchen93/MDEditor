# ADR 0115: Bounded HTML text nodes

Status: Accepted, 2026-11-01.

Multi-megabyte HTML text nodes can produce giant horizontal overflow, truncated wrapping and missing visible tails despite overflow-wrap:anywhere. After sanitization, split HTML text nodes larger than 1 Mi UTF-16 units into at most 64 Ki units separated by empty comments. Preserve surrogate pairs and CRLF at boundaries; keep raw-text and non-HTML namespaces on their existing path. Canonical Markdown, source/history/disk semantics and security policies stay on the existing code paths.

Old frontend controls reproduce five layout failures and five passes. Four smaller controls retain identical source hashes and geometry. The first candidate passes all ten new layout/download cases but fails six old five-second frame-ready polls; replace only those two suites' readiness strategy with standard frame-navigation completion while retaining every text/edit/undo assertion. Existing production performance budgets and visual baselines are unchanged. Preserve first-candidate failures and the exact inverse for all three old files.

Final acceptance covers 3585 units, 140 related and 1549 full browser cases, default Release, production performance gates, eight actual HTML downloads, six native BOM/CRLF files and 24 full-byte saves. Inspect three native end images with sync disabled for direct end verification, then restore the setting. Native DOM selection is not OS clipboard validation. Initial diagnostic locator encoding failure and a partial unit JSON from a failed deep-Buffer assertion process are retained separately.

CPU/layout diagnostics do not reproduce or resolve the historical fourteen-second preview restoration wait. Correct wrapping increases real layout work over clipped content. This decision accepts text/layout correctness, not general responsiveness, synchronized end-scroll completeness, physical input or whole Typora parity. See the [review](../LONG_HTML_TEXT_LAYOUT_REVIEW_2026-11-01.md) and [evidence](../assets/bounded-html-text/README.md).
