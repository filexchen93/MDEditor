# 0102: Combine enabled extension block-start hints

Status: Accepted

Date: 2026-10-29

## Context

Profiling the accepted default Release's public whole-document copy path attributes about 37% of sampled time to extension block-start searching. Marked invokes each registered block-start advisory on the same remaining source and uses only the earliest returned position. Independent TOC, alert, footnote-definition and block-math hints repeatedly search long tails for absent markers even when another enabled boundary is nearby.

An independent Node probe found value-checked negative-suffix caching substantially slower; changing individual marker searches offered no clear gain. A combined advisory preserved the complete Marked output while reducing the observed Marked-only cost. Native latency remains a separate acceptance gate.

## Decision

Collect the existing literal marker and anchored grammar definitions for enabled block extensions during render-scoped extension creation. Register one combined advisory through the first enabled block extension; retain undefined start properties on later entries. Scan possible marker prefixes in source order, ignore disabled definitions, and apply the original matching rule and line-boundary checks. Return the first valid enabled boundary, equivalent to the minimum of independent results.

Keep all tokenizers, renderers, hooks, profile flags and anchored grammar unchanged. A start advisory only clips the paragraph search window; the existing tokenizer still decides syntax. Inline start functions remain independent. No suffix cache, root-source assumption, global mutable state, sanitizer change or new document model is introduced.

Single-feature tests enable only their target feature to retain independent grammar coverage. Add all sixteen feature combinations, arbitrary/reversed/suffix inputs and complete-output comparisons against independent reference hints. Preserve all existing assertions. The fixed combined marker set corresponds to the four current registered definitions and is covered by these tests.

## Verification

Verify factory tokens after removing registry initialization and normalizing registration calls, all tokenizer/renderer/hook method bodies, and all literal marker/grammar arguments. Compare identical browser tests on the previous frozen build and candidate, including rich copy/cut in all layouts, source/MIME, TOC/alerts/math/footnotes, security and undo. Work counters detect repeated tail searches but do not replace output or latency evidence.

Require project checks, focused and complete browser regressions and a default Release. Compare old and new immutable default Release binaries in sequential ABBA task processes, fresh WebView caches, fixed 1 MiB source, natural idle, exact source/rich-HTML/disk hashes and sampled private bytes. Keep CPU-sampling attribution separate from unprofiled event durations. Preserve rejected probes and the ES2022 test-preparation failure. Adopt only if measured benefit justifies retaining the change; otherwise restore the accepted baseline. The full Typora goal remains active.

## Outcome

The final checks passed 3306 units, 114 focused and 1366 full browser cases and the default Release. Twelve native ABBA copies retained exact source and rich HTML; observed six-copy median event time changed from 2351.8 ms to 1410.5 ms (40.0% lower). This fixed-corpus improvement justifies retention. See [the review](../COMBINED_BLOCK_START_REVIEW_2026-10-29.md) for timing, sampled memory, preparation failures and acceptance boundaries. The whole goal remains active.
