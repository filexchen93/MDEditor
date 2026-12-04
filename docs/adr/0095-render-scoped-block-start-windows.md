# 0095: Reuse render-scoped block-start search windows

Status: Rejected

Date: 2026-10-29

## Context

The shared Marked extension supplies look-ahead hints for TOC, alerts, footnote definitions and block math. A fixed Release CPU diagnostic attributed most of a 1MiB copy's synchronous time to repeated TOC/footnote start expressions over overlapping remaining suffixes. Natural idle left many temporary DOM nodes, but a separate forced-collection diagnostic reclaimed them; this is not proof of a persistent DOM leak. DOM parsing, serialization and ID lookups did not explain the dominant time in that corpus.

Nested Marked block inputs may be transformed quote/list/footnote text. Mapping every request to the original document by length or retaining syntax-tree ownership would not establish that the text matches.

## Decision

Keep the existing four expressions and their exact returned start positions. A fresh extension factory shares a small window cache among the four hint functions. Reuse a result only when the current input is an exact string-value suffix of a cached window. A positive result is reusable only while its preceding newline remains in the suffix; once consumed, search with the original expression again. A negative result remains negative for such a suffix. Different or transformed inputs use their own search unless the same value relation is independently established.

Keep at most eight windows with a total of 4Mi UTF-16 source units registered in the cache. Evicted or larger windows use the original search; do not truncate text, disable features or change source/HTML. These counts bound registered window values, not total heap usage or backing-string retention. All entries are local to one render-scoped factory; no document, profile, DOM or application-global cache is added.

This changes only hints, not tokenizers, renderers, grammar, sanitization, clipboard limits, source state or file metadata. It does not claim linear complexity for arbitrary inputs: exact suffix comparisons still have cost, and oversized or evicted windows may be searched again.

## Verification

Compare the same final test bytes on old and new source. Cover LF/CRLF, indentation, consumed markers, unrelated transformed inputs, deterministic changing-window comparisons against the prior expressions, profile switches and full Marked output for containers/literal HTML/code/footnotes/math. Track known-negative regex input work independently from wall-clock test timing.

Require complete project checks, browser regressions, default-feature Release and consecutive independent A–B–B–A copy observations using frozen binaries/corpora. Preserve original text and rich-HTML hashes. Keep CPU/prototype/forced-GC diagnostics separate from final uninstrumented-or-counter-instrumented observations, and do not infer physical clipboard interoperability, universal latency or absence of leaks from them.

The candidate passed semantic tests and targeted browser checks, but consecutive default-Release A–B–B–A observations rejected it: the six-event median grew from 5919.75 ms to 21952.95 ms. Comparing whole suffix values cost more than the scans it avoided. The full browser run was stopped and remains incomplete; the candidate was rolled back. Raw rejection evidence is in `test-results/copy-cost-stage104/candidate1-rejection.json`. This proposal is retained to explain the rejection. The broader Typora goal remains active.
