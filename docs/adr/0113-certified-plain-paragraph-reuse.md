# ADR 0113: Certified plain-paragraph reuse

Status: Accepted, 2026-10-31.

Repeated parsing of a very long single plain paragraph appears in actual Release replacement and undo CPU profiles. Add an outer Markdown parse wrapper to reuse only a previously completed, certified plain Paragraph tree after small plain edits. Keep the original parser for syntax-bearing text, changes to block starts, partial ranges and early stopping. The shipping threshold is 1 Mi UTF-16 units and each changed gap is bounded to 8192 units. Preserve node types and properties, and certify trees using weak references.

Certification uses an unquantified excluded-character search: the prior quantified Unicode whitelist overflowed on a 10 MiB input. The shared renderer skips the upstream Setext rule for single-line text, since a Setext heading requires a second line; multiline tokenization still delegates unchanged. Both huge-input stack failures and their corrected regressions are retained.

A fragment beginning at zero does not prove the original block start survived. Require offset zero and at least sixteen unchanged initial units. The first candidate missed this constraint: deleting a prefix exposed code indentation. Its build/native waiter were cancelled; the exact counterexample and three prefix-deletion regressions now pass.

Validation includes 3556 units, 60 related and 1531 full browser checks, default-feature Release, production benchmarks, and eight native ABBA runs with exact full-file save hashes after replacement, undo, formatting and redo. Native timings contain protocol and frame scheduling; they establish a bounded local observation, not general physical-input or Typora parity. See the [review](../PLAIN_PARAGRAPH_REUSE_REVIEW_2026-10-31.md) and [evidence](../assets/plain-paragraph-reuse/README.md). The 1 MiB control does not activate the optimization and had a higher observed undo median/P95; some 10 MiB replacements still exceeded 100 ms. This scoped acceptance does not establish universal tail-latency improvement. The wider goal remains active.
