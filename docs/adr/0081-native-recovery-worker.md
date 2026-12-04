# ADR 0081: Encode large native recovery snapshots in a worker

Date: 2026-10-21

Status: Rejected

## Context

The desktop adapter encodes the complete recovery JSON on the editing thread.
An owned native event-loop trace identifies repeated 1000 ms timer 163 as the
recovery callback by its actual application source location. Slow input windows
include 121–209 ms timer tasks. Earlier CPU samples independently identify JSON
serialization and UTF-8 encoding inside that path. Snapshot flattening and raw
IPC remain separate costs.

The previously observed roughly 350 ms statistics-associated tail did not recur
in a later unchanged, uninstrumented control. That control has source/hybrid P95
of 66.2/55.7 ms. Neither the time-of-day difference nor tracing is a code benefit;
future comparisons must use fresh fixed executables under current conditions.

## Proposed implementation, not retained

- Keep small recovery writes direct. At a combined 256 Ki UTF-16 text units,
  serialize through a same-origin module worker using the existing pure
  `serializeRecoverySnapshot` function, without changing its JSON or byte format.
- Transfer the worker's encoded buffer to the caller. Terminate the per-request
  worker after success, failure, invalid output or a 30-second timeout. Avoid
  adding another queue of snapshots.
- Preserve the shell's one pending write, queue-head canonical capture, retries,
  ordered clears and native atomic replacement. The adapter still awaits the
  final raw-byte native save before its promise resolves.
- Retain synchronous serialization if a platform has no Worker API. A worker
  startup/runtime failure rejects the write through the existing recovery error
  and retry flow; it does not send partial bytes or overwrite an existing file.
- Verify exact Unicode/control-character bytes and resource cleanup, then run
  the real WebView2 build with source/disk/latest-recovery checks. Keep tracing
  separate from uninstrumented ABBA latency evidence.

## Rejected statistics experiment

The worker trace still exposes delayed frames: microtask/timer checkpoints arrive
around 22 ms while a frame waits over 400 ms. An explicit animation-frame yield
with a timer fallback was tested separately. Four uninstrumented ABBA runs did
not establish lower source P95. The experiment is preserved and its statistics
source/tests are restored exactly to their stage 0080 bytes. It is not part of
the accepted worker implementation. Foreground-window conditions were not
continuously established, so background throttling is not accepted as its cause.

## Consequences

Only JSON serialization and UTF-8 encoding move off the editing thread. Canonical
snapshot capture, structured cloning, result handling and IPC still use it.
Workers use extra memory and startup work; per-request termination releases their
heap after each result. This decision does not establish peak-memory bounds or
constant-time recovery, and unsupported platforms keep the original synchronous
path. No dependency, native permission or Rust format change is required.

## Final decision

Reject both the per-snapshot worker and frame-yield experiments. The worker-only
ABBA runs keep exact source/disk and revision-400 recovery, but hybrid P95 rises
from 166.5/168.0 ms before to 273.4/290.5 ms after. Shorter recovery timer tasks in
a separate trace are insufficient to accept the intended input improvement.
The statistics experiment likewise fails to establish lower source P95.

Restore the authenticated stage 0080 product sources and generated Release
executable. Keep all trial sources, binaries, traces and failed hypotheses.
The foreground query was unavailable, so no foreground-input acceptance is
claimed. See the [audit](../BACKGROUND_WORK_INPUT_AUDIT_2026-10-21.md).
