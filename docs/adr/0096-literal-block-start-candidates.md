# 0096: Locate literal candidates before block-start grammar checks

Status: Accepted

Date: 2026-10-29

## Context

The shared Marked extension repeatedly searches remaining paragraph suffixes for TOC, alerts, footnote definitions and block math. In the fixed 1MiB native-copy CPU diagnostic, TOC and footnote start expressions accounted for about 4.55 seconds of recorded self samples. DOM parsing and ID lookup did not explain most of that event's cost.

Reusing regex objects alone did not materially improve the isolated observation. The exact-suffix cache in [ADR 0095](0095-render-scoped-block-start-windows.md) passed semantic tests but made real copying substantially slower, so it was rejected and rolled back.

## Decision

Search native string literals for candidate markers: `[t` or `[T`, `>`, `[^`, and `$$`. Inspect at most three preceding ASCII spaces and require the preceding LF. Validate candidates with the original expression anchored at that LF, retaining its flags and trailing-line rules. After an invalid candidate, move to the next LF: a later marker on the same line cannot have only zero to three spaces before it. Return the same UTF-16 line offset as the prior hint.

Keep this search stateless. Nested or transformed Marked inputs are examined as their own strings, without assumptions about offsets in the original document, full-string equality checks or cached source windows. Tokenizers, renderers, profile switches, sanitization, clipboard limits and document state are unchanged.

Native literal search can still traverse overlapping suffixes; this is not a universal linear-complexity claim. Candidate-dense or different documents may have different costs.

## Verification

Compare exact returned offsets against the previous expressions for LF/CRLF, indentation, invalid markers before valid later lines, consumed prefixes, unrelated nested inputs and deterministic generated windows. Compare complete Marked output for code, raw HTML, lists, quotes, footnotes, TOC and math. Check the same final tests on old and new source.

Require full project checks, focused and complete browser regression, default-feature Release and consecutive independent A–B–B–A native-copy observations. Verify original bytes, selection and rich-HTML hashes. Keep CPU and forced-GC diagnostics separate from primary copy timing. Physical input, OS clipboard recipients, universal latency and absence of leaks remain outside these observations.

Accepted after 3225 units, 74 focused and 1327 full browser cases, default Release, consecutive copy observations and separate compatibility/CPU/GC checks. The fixed-corpus median changed from 5913.30 ms to 2464.00 ms with identical source and HTML hashes. See [the review](../COPY_COST_REVIEW_2026-10-29.md) for memory observations, rejected candidates and limits. The broader Typora goal remains active.
