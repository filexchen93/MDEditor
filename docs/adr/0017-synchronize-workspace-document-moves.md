# 0017: Synchronize saved open documents during workspace moves

- Status: Accepted
- Date: 2026-10-01
- Supersedes: the closed-document requirement for reference-aware Markdown moves in [0008](0008-authorized-folder-workspace.md); extends [0016](0016-synchronize-open-document-links.md)

## Decision

Reference-aware document and directory moves accept saved open documents. The UI approves snapshots of every affected open reference document and every open Markdown document inside the moved source. Dirty documents, read-only documents, disk conflicts and an in-flight auto-save stop the operation. The shared `open-link-sync.ts` module also serves same-directory rename; it locks mounted hosts during the transaction, verifies disk bytes against normalized editor text and rechecks queued edits after each disk read.

The native request carries the exact confirmed link preview and approved fingerprints. Native code rechecks the preview, validates every snapshot against an existing exact-file capability inside the authorized root, and verifies affected and relocated open files before moving anything. The existing destination containment, no-overwrite, scan bounds, target-only rewrites, atomic save and rollback workflow remains in effect.

Results include local UTF-16 edits and new fingerprints for rewritten open documents, plus path-only updates for relocated open files with unchanged contents. Native exact-file capabilities and recent-file paths move with the source tree. The UI keeps the editor instances and existing history. Applying a link rewrite creates one isolated undo transaction per document and marks the synchronized revision saved; a path-only update creates no text revision. Saving later uses the new path and fingerprint.

## Consequences and verification

The filesystem move is not part of Markdown undo. Undoing a link update marks that document dirty at its new location. Files without links retain their original disk bytes, encoding and line endings. General moves with no link changes continue through the existing ordinary relocation command. References outside the authorized workspace are not scanned, and image move/copy/consolidation still retain their independent open-reference policy.

The image policy is subsequently extended by [ADR 0018](0018-synchronize-workspace-image-operations.md) to support saved open reference documents.

Rust regression coverage includes a moved directory containing both rewritten and unchanged open documents, inbound and outbound links, missing snapshots, BOM/CRLF, Unicode and exact file bytes. Browser coverage includes document and directory moves, local undo, saving at the new path, external-body-change refusal and retained same-directory rename behavior. A native WebView scenario moves a directory with two open Markdown tabs, checks disk bytes and local undo, and saves an unchanged moved document through its relocated capability. Native-test builds confirm the directory-move prompt automatically; production confirmation remains interactive.
