# 0105: Batch ordinary ASCII word continuations during inline Markdown parsing

Status: Accepted (measured corpus input improvement; broader latency and memory remain open)

Date: 2026-10-29

## Context

The accepted Release remains slow when editing a 10 MiB single line with default wrapping. Three CPU-profiled one-character replacement/undo pairs attribute approximately 60–79% of sampled time to the Markdown leaf-finishing stack, including inline parser dispatch. This diagnostic includes profiler overhead and overlapping stacks; it is not a latency comparison.

The installed CommonMark/GFM parser tries its inline parsers at every character. An initial additional callback reduced long ASCII-word work but added cost to Chinese and punctuation-heavy content. Its full browser run also recorded two long-formula mode-switch timeouts; six subsequent traced repetitions passed with the same assertions and 30-second limit, while switching to hybrid still took several seconds. Keep that latency issue open rather than treating a retry as a fix.

## Decision

Reuse the existing GFM Autolink dispatch slot through its public configuration. Delegate ASCII input to the original exported rule first; retain every recognized link unchanged. If it declines an ASCII letter or digit, advance over the remaining contiguous ASCII alphanumeric characters without creating nodes. The other inline opening rules have already had their opportunity, and GFM cannot begin a second link inside that run. Reject a non-ASCII starting character directly, since it cannot begin the original GFM autolink pattern; other parsers still see it. Punctuation continues through the original rule. No additional per-character parser callback is installed.

Share this configuration with the existing editor, block-math base and outline parser. Do not change the dependency, parser internals, renderer, save points, selection, history, recovery or file I/O. The initial implementation, CPU profiles, wider-corpus cost observations, rejected variants and failed/full traced reports remain available separately from final-candidate evidence.

This rule assumes the application's current CommonMark/GFM plus footnote/math/header dialect and the ordering of the existing GFM Autolink rule. Future extensions that assign syntax to word-internal ASCII letters or digits after that dispatch slot must revise the rule. It is not offered as an arbitrary third-party parser optimization.

## Required evidence

Compare complete syntax-node names and positions with the unchanged grammar over the pinned CommonMark/GFM examples, lexical boundary combinations, deterministic Unicode/marker fuzz, nonzero offsets, incremental edit/restore and every relevant optional profile. A dispatch-count test on the actual configured editor must fail on the old version and pass unchanged on the candidate; use no timing threshold in unit tests. Preserve all existing assertions.

Require project checks, related and complete browser regression, default Release, then a frozen native old/new/new/old comparison with exactly one selected character per sample, unchanged full disk bytes and loaded entry/executable identities. Include mixed Markdown and ordinary text in subsequent corpus checks; record remaining workload limits explicitly. CPU profiles and Node parser probes alone cannot establish application input improvement or physical input P95. Whole Typora parity remains active.

## Result

Final checks passed 3349 unit tests, 28 targeted and 375 related browser cases, 1392 full browser cases and the default Release. A fixed 1280×800 native ABBA completed 240 replacement/undo pairs across three corpora with identical source bytes, loaded identities and font/wrapping conditions. At 10 MiB, pooled replacement median changed 1238.65→204.29ms and undo 2544.76→386.24ms; mixed Markdown medians were approximately unchanged. Five candidate layout/restart images were inspected.

The primary short-idle heap gap prompted a supplemental 30-second observation: old/new heaps later measured approximately 9.94/12.40 MiB, without forced GC. This is not leak or peak-memory proof. Keep remaining input tails, seconds-long formula mode switches, physical input and the prior OS clipboard failures open. See [the review](../PLAIN_WORD_PARSING_REVIEW_2026-10-29.md) for raw conditions, all failed/preparation runs and independent verification.
