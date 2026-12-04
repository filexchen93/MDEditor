# 0005: Atomic save and recovery

- Status: Accepted
- Date: 2026-08-23
- Last amended: 2026-10-01

## Context

Directly truncating a target before writing can destroy a document on process termination, permission changes, full disks or hardware failure. External edits must not be overwritten silently.

## Decision

Before saving, compare a disk fingerprint. Write complete encoded bytes to a uniquely named temporary file in the target directory, flush it, preserve permissions where possible, then use the platform's atomic replacement primitive. Update the saved revision and fingerprint only after success. Recovery snapshots use the same discipline in the application-data directory and target at most two seconds of recent input loss.

Recovery format version 2 stores the ordered set of dirty workspace documents
and the active document ID in one atomic payload. Version 1 single-document
snapshots are migrated during parsing. Restored documents always receive new
untitled IDs and lose native path authorization, so each must pass through an
explicit Save As dialog before it can write to disk.

Auto-save is an opt-in renderer policy and defaults off. Its selectable idle
delay is 2, 5, 10 or 30 seconds. It may call the normal save command only for a
dirty, writable document that already has both a path and disk fingerprint.
The saved revision is the revision captured when the write starts, so edits
made during the write remain dirty and recoverable. Untitled documents never
trigger Save As automatically. Any background save failure pauses that tab
without automatic retry until a successful manual Save or Save As resolves it.

## Alternatives considered

- Truncate and write in place: rejected because interruption can leave an empty or partial file.
- Unconditional periodic direct autosave: rejected because it can overwrite
  external edits, repeatedly fail and blur explicit save state. The opt-in idle
  policy still uses the normal fingerprint-checked state machine.
- Recovery files beside documents: rejected because it pollutes user directories and may leak content.

## Consequences

Native adapters need platform-specific replacement behavior and fault-injection tests. Cross-device moves are not part of save; Save As must create its temporary file beside the destination.

## Review conditions

Review if a target filesystem cannot provide the assumed replacement semantics or durability tests show a gap between flush and replacement.

## 2026-10-01 extension: bounded Windows replacement retries

An actual native image-operation workflow encountered Windows access denial on a subsequent save. Atomic replacement now retries Windows access-denied, sharing-violation and lock-violation errors at most 12 times, waiting 20 ms between attempts. This protects against short-lived replacement blockers; it does not bypass file permissions or retry every filesystem failure.

The already flushed temporary file is retained for those attempts. Before every replacement attempt the target fingerprint is checked again. A new external version cancels with a conflict, while an exhausted retry limit returns the filesystem error and cleans up the temporary file, retaining the original target. Normal saves add no wait.

Windows tests hold actual file handles without `FILE_SHARE_DELETE`: releasing the handle permits a later replacement without rewriting the temporary file, an external edit during the retry is preserved, and a permanently held handle exhausts the retry count without changing the target or leaking a temporary file. This demonstrates the bounded sharing-lock behavior; it does not establish which external handle caused the earlier native access denial.
