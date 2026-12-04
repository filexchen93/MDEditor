# 0104: Track canonical save points independently of edit counters

Status: Accepted (save-state correctness; long-line responsiveness remains open)

Date: 2026-10-29

## Context

Every document change, including undo and redo, advances the application's revision counter. Comparing that counter to the revision captured by a save therefore leaves the document dirty after undo restores its saved source. Revisions are also used for asynchronous writes and recovery ordering, so rewinding them would break other contracts.

The saved source must mean the snapshot actually written. A save acknowledgement cannot clear newer edits, and undo during a pending write may first return to the old on-disk source and become dirty again once the new snapshot is committed. Recovered drafts have no established clean source until a successful save.

## Decision

Opt the application editor into an immutable CodeMirror Text save-point field. Keep one saved snapshot; compare exact canonical text with Text.eq, which skips identical shared subtrees and compares changed leaf text without flattening the whole document through getText. A separate capture operation isolates history around save initiation, keeping the saved state reachable during adjacent typing. Record the snapshot only after a successful write; failed or cancelled writes leave the prior checkpoint intact.

Report an optional atSavePoint flag with document metadata. A confirmed match advances both current and saved revision to the new monotonic counter; other edits retain the saved revision. Save acknowledgements explicitly report whether current source matches the written snapshot. When a reload resets counters and an acknowledgement describes different source, advance the counter conservatively rather than treating colliding numbers as a clean document. Calls without snapshot information retain their previous revision behavior.

Use the same capture/acknowledgement path for manual save, autosave and merge save, and establish the current checkpoint after approved link synchronization. Snapshots are portable across an editor remount for the same application document. A pending unmounted source is converted to canonical Text only if an editor exists when its write completes. Initially dirty recovered editors have an unknown checkpoint. Save snapshots remain transient; session/recovery formats, encoding, newline policy, fingerprints and atomic native I/O are unchanged.

Tracking is optional for other SourceEditor consumers. Without it, the existing bounded metadata notification and payload shape remain unchanged. Canonical editor text remains the source of truth; the checkpoint is an immutable prior version, not a second editing model.

## Cost and verification

Exact comparison is not universally constant-time. An independent Node probe used 1 and 10 Mi UTF-16 code units, not file-byte MiB: shared mixed-text comparisons were inexpensive, but a fresh same-length edit in the middle/end of a long single line showed roughly 7–13 ms at the larger size. This is mechanism evidence, not native input latency. Keep that limit explicit and verify the actual application before retaining the change.

Identical eight old/new browser cases failed on the old build and passed on the candidate. Project checks passed 3327 unit tests, 321 related browser cases and 1392 full browser cases; the default Release passed three-layout save/undo/redo and clean restart checks with exact BOM/CRLF disk bytes. Existing browser assertions remain an exact prefix. See [the review](../SAVE_POINT_REVIEW_2026-10-29.md) and its independently verifiable evidence.

The final native observation resets the caret and verifies a one-character selection before each of twenty replacement/undo pairs per 1/10 MiB UTF-8 corpus. The 10 MiB single line remains slow: replacement median 1287.01ms and observed P95 2450.31ms; undo median 3457.91ms and observed P95 4629.40ms. These CDP-to-two-frame timings have no old/new native control and do not establish physical input P95 or no performance regression. Retain the correctness fix; long-line responsiveness, physical input and the existing OS clipboard failures remain open. Earlier driver failure and excluded selection-growth observations remain archived. Whole Typora parity remains an active goal.
