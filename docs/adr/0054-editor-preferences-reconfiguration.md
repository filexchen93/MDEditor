# 0054: Editor preferences reconfiguration

Status: Accepted (2026-10-15)

Date: 2026-10-15

## Context

Cached document activation and the settings effect both configure editor
preferences. A fresh callback object was also created at each call. Repeated tab
switches therefore rebuilt an equivalent theme and preference compartment even
when settings did not change. Two runtime baseline cases reproduce theme
identity changes before and after an actual font/wrapping update.

## Decision

Keep a normalized preference snapshot per editor and dispatch reconfiguration
only when scalar values, callback identity or custom dictionary contents change.
Copy dictionary input so later caller mutations remain observable. Update the
snapshot only after reconfiguration succeeds, allowing failed application to be
retried. Preserve replacement/default semantics and real setting updates.

Use one stable React dictionary callback forwarding to the existing live ref.
Retain both lifecycle call sites and their existing ordering before focus and
selection restoration; equivalent second calls become no-ops. No document bytes,
selection or history are changed by an equivalent preference update.

The native performance runner supports explicit fixed executable snapshots,
records their SHA-256 and checks it again after execution. Configure both service
and capability paths, and record the sampled process path/PID. Preserve fixture
hashes, real save-byte assertions and fresh isolated application profiles.

## Validation

Core cases cover equivalent defaults, copied/mutated dictionaries, each real
setting change, replacement callbacks and failed reconfiguration retry. Browser
cases verify unchanged theme identity, cached selections/undo, and changed
font/wrapping application followed by reuse.

Four native runs use baseline/optimized/optimized/baseline order with the same
corpus and host metadata. Tab-tail latency varies and does not establish a stable
improvement. I/O-to-paint and memory samples are diagnostic, not a native latency
gate, leak fix, exact cold-start or same-hardware Typora comparison.

Formatting, build, lint and all 2251 unit tests in 73 files pass. The two added
browser flows and all 796 Chromium cases pass; Edge 155 WebView passes 83 cases,
including DOCX export. Both fresh-process recovery phases pass. Frontend and
native hashes remain consistent across functional runs, and owned processes exit.

The isolated production browser benchmark passes existing thresholds: 1 MiB/
10 MiB input-to-paint P95 is 99.7/134.3 ms, outline readiness is 228.1/2509.4 ms,
and 59 long tasks total 5608 ms with the longest 231 ms. This is a separate
measurement from the native diagnostic comparisons above.

Runtime acceptance and individual samples are tracked in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
