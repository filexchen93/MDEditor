# ADR 0011: File conflicts and saved application sessions

- Status: Accepted
- Date: 2026-09-29

## Context

The released editor detects external file changes and protects dirty recovery drafts. Daily use also needs direct file actions, a way to resolve save conflicts, and continuation of saved work after restarting. The maintainer authorized all three improvements without reopening first-release manual acceptance.

## Decision

Document tabs expose Rename, Copy Path and Reveal through a keyboard-accessible context menu. F2 renames the active authorized file. Untitled documents cannot use path actions; read-only documents cannot be renamed. Reveal and disk reads accept only exact native-issued, canonical authorized Markdown paths. Copy Path presents ordinary Windows paths without the extended-length prefix.

Native save failures have a typed `external-change` code. A manual save opens a conflict dialog; automatic saving pauses the affected tab and shows a non-modal banner. The dialog compares plain text without rendering document HTML. Comparison has bounded work and explicit omission notices for large documents. Refresh, cancel and comparison do not modify text or undo history.

Reload requires confirmation when dirty and rereads the disk after confirmation. It replaces only that document, updates its fingerprint and encoding metadata, and clears its undo history so discarded editor text cannot be restored accidentally. Selection and reading position are clamped to the fresh document. Save Copy retains editor text and undo history. The original path is protected by canonical destination checks, including when the original was deleted. Cancel or failure preserves the dirty document and its paused automatic-saving state. Successful resolution resumes normal saving.

The 2026-10-01 follow-up adds selective two-version merging. Exact, complete comparisons expose contiguous difference hunks. Adopting a disk hunk is an isolated local Markdown transaction and does not write the file; the other local content and undo history remain. Insertions, deletions, final newlines and CRLF receive exact source edits. Excerpted, simplified, truncated and mixed-newline comparisons do not offer hunk edits.

“保存合并结果” explicitly writes the current full text, including differences the user retained locally. It uses the fingerprint of the displayed disk snapshot through the existing atomic save command. A disk change after comparison refuses the write, retains the local merge and requires refreshing the comparison. Successful saving keeps editor history and resumes ordinary saving. This is manual two-version reconciliation; it does not infer a three-way merge from a missing base version.

Application session metadata is stored atomically in the application's own `state/session.json`. It records authorized saved-file paths, the authorized folder, active file, source/hybrid mode, single/split layout, selection and source/preview reading anchors. It contains no Markdown text. The native writer checks every path against current authorization. The record is versioned, rejects unknown fields and invalid positions, and is limited to 64 files and 256 KiB of JSON.

On startup the native app reads this record and reopens existing canonical Markdown files from current disk bytes with fresh fingerprints and authorization. Missing or changed paths are skipped with warnings. Each file is limited to 32 MiB and the combined restored contents to 64 MiB. A missing folder does not prevent restoring individual documents. Invalid session metadata is preserved until explicitly cleared; it does not block normal editing or dirty recovery.

Dirty recovery remains separate: recovered unsaved content opens as untitled drafts requiring Save As, alongside the freshly reopened disk documents. The latest dirty draft is active when recovered. Session metadata never silently writes those drafts over their former paths. Disabling “启动时恢复上次会话” removes the metadata record and does not disable dirty recovery.

Positions are sampled every second and metadata changes are queued in order. Blur/pagehide triggers an additional save attempt. Abrupt process termination can lose the most recent position sample; source safety continues to use the existing dirty recovery mechanism.

## Verification and consequences

Browser contract tests exercise menus and keyboard focus, F2, text-safe differences, latest-disk reload, copy cancellation and refusal, deleted originals, paused automatic saving, settings opt-out, corrupt records, renamed/closed tabs and separate recovery drafts. Native tests use actual Rust commands for conflicts and copy saving, plus two separate application processes to verify restored folder, file, source caret, distant scroll, latest disk bytes and saving authority after restart.

The isolated WebDriver build may accept the exact recovery/reload confirmation text and provide a predetermined copy destination. Production uses OS dialogs; automated checks cover the accepted result and command behavior, not physical OS dialog interaction. No first-release manual checks are relabeled as passed.
