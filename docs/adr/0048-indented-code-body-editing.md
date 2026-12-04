# 0048: Indented code body editing

- Status: Accepted
- Date: 2026-10-13
- Runtime acceptance: 2026-10-14

## Context

Indented code was excluded from the same-block literal selection path. Multiline
input and paste could lose its four-column structural prefix, and cross-block
editing could flatten a nested code endpoint or duplicate its outer prefix.
Whitespace-only rows have no CodeBlock node until content is typed, including
the empty continuation created by Enter.

## Decision

Include parsed CodeBlock bodies in literal selection transactions. Separate
outer container syntax, four-column code indentation and payload whitespace;
preserve spaces and tabs in the payload. New physical lines receive the current
code continuation, and Enter also retains payload indentation exactly once.
Physical middle rows missing structural indentation get the required prefix on
input. Source mode retains byte-exact replacement behavior.

For a bounded whitespace-only row, probe one character in an undispatched
immutable state. Let the existing grammar decide code identity, container width
and paragraph interruption. Normalize the inserted character out of source
coordinates, share the existing 50 ms parse budget and retain the 32768-character
row limit. No probe content or new persisted AST becomes document state.

Use the existing balanced raw/prose transaction for nested indented endpoints.
The common-container boundary restores outer syntax and code indentation once;
only a root code fragment carries its physical first-line prefix itself. Resolve
first/last body positions toward CodeBlock at syntax boundaries. Preserve task
identity, independent lanes, the main caret and one-step undo. Composition and
read-only guards continue to apply.

## Verification status

The independent 162-case baseline reproduced 119 failures. Empty-row boundaries
reproduced four more; nested cross-block endpoints reproduced 28 failures before
scope support, then exposed 14 duplicate-prefix failures. Final first-character
endpoints exposed nine failures. A mixed paste test initially expected subsequent
input inside the pasted block; it now matches the existing contract to resume
the following prose, with the retained code lane continuing inside code.

The expanded core suite has 222 cases. The full project passes formatting,
compilation, lint and 1986 unit tests in 69 files; one older unsupported-code
expectation was replaced by an explicit prefix-preserving assertion. The new
49 browser flows and four native groups pass focused acceptance. The frozen build
passes all 719 Chromium cases, all 76 Edge 155 WebView cases and both fresh-process
recovery phases. Frontend HTTP/file and binary hashes are unchanged. The final
production-browser benchmark passes all existing thresholds: 10 MiB mixed
input-to-paint P95 168.9 ms, outline 3274.6 ms and longest task 344 ms. These local
results do not prove native performance, physical OS IME or complete Typora parity.
