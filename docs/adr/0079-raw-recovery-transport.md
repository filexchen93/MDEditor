# ADR 0079: Bounded recovery snapshots and raw transport

Date: 2026-10-21

Status: Accepted

## Context

The native application still takes explicit canonical Markdown snapshots for
automatic recovery, as required by ADR 0064. A 10 MiB native typing profile
identified a 202 ms long task overlapping a hybrid input sample. Approximately
199 ms of sampled inclusive time in that input window belonged to recovery
serialization and IPC. The desktop adapter encoded recovery JSON as UTF-8,
converted those bytes to Base64, and then sent the Base64 string inside another
JSON request.

This observation identifies one source of interference. It does not explain all
slow samples: statistics scans, parsing, garbage collection and scheduling remain
separate costs.

Expanding the native probe to 100 samples per mode exposed a separate safety
failure. Both the original and raw-transport-only executable restored the full
canonical source after 200 input/undo samples, but automatic recovery lagged far
behind the final revision 400. The window stayed visible and focused, and its
one-second timer kept running. The shell retained a complete snapshot in a new
promise-chain entry on every timer tick, regardless of outstanding writes. A
controlled 3.5-second adapter delay reproduced the consequence: the second write
sent revision 2 while the current document was already revision 3.

## Decision

- Send the existing serialized recovery `Uint8Array` as a raw Tauri request body.
  Tauri 2 supports raw bodies on the desktop platforms targeted by this adapter.
  The installed Rust and JavaScript APIs must be checked as well as the
  [official raw-request documentation](https://v2.tauri.app/develop/calling-rust/#accessing-raw-request).
- Accept raw bytes in the recovery save command and reject a JSON body before
  accessing the recovery file. Keep the recovery JSON format, canonical source,
  atomic replacement, save ordering, error reporting and one-second timer.
- Allow only one pending recovery save. Skip snapshot capture while it awaits
  earlier operations or native I/O, and capture current canonical state only at
  the head of the operation chain. A later timer tick retries with the latest
  state. Reset the pending flag on success, early return and failure. Keep clears
  ordered with saves, including a closed old tab followed by a new dirty draft.
- Keep explicit recovery loading compatible with existing recovery files. This
  decision changes the private frontend-to-backend save transport, not the file
  format or normal Markdown save/export transport.
- Verify exact native bytes, invalid-request preservation, real process-restart
  recovery, controlled slow writes, retries, close/clear ordering, and the latest
  complete 10 MiB recovery source after typing/undo.
- Compare immutable Release/WebDriver executables with the same public input
  probe and 100 samples per mode in fresh sequential ABBA runs. Profiled runs
  remain exploratory and are excluded from those timing comparisons.

## Consequences

Recovery save avoids Base64 allocation, its JSON wrapper, and an unbounded queue
of obsolete full-document snapshots. Snapshot flattening and JSON serialization
still occur on the frontend; this is not an assertion of constant-time recovery or a complete solution for
long-document latency. Other byte transports remain unchanged.

Input timing starts at an observed DOM event, includes application revision, and
ends after frame opportunities. It does not measure physical keyboard input,
Chinese OS IME, display scanout, or split-preview performance. Both final native
100-sample-per-mode runs restored the exact source and latest revision-400 recovery
snapshot. Both original runs failed the unchanged latest-recovery check. Source
P95 remained approximately 377–379 ms in the final runs, and the hybrid ranges
overlapped, so no stable overall tail-latency improvement is accepted.

The 2820 unit checks, 28 focused browser checks, 1032 complete browser checks,
103 Rust tests (five explicit integration tests ignored), strict Clippy and
three final native transport/restart checks passed. Full native-suite, physical
input and broader Typora acceptance remain separate. See the
[audit](../LONG_DOCUMENT_INPUT_AUDIT_2026-10-21.md) and
[sealed evidence](../assets/recovery-transport/README.md).
