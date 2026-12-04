# 0018: Synchronize saved open documents during image operations

- Status: Accepted
- Date: 2026-10-01
- Supersedes: the closed-reference requirement for image move, copy and consolidation in [0008](0008-authorized-folder-workspace.md); extends [0016](0016-synchronize-open-document-links.md) and [0017](0017-synchronize-workspace-document-moves.md)

## Decision

Moving an image, copying it and switching references, and consolidating local images accept saved open reference documents. They use the shared open-link synchronization preflight: mounted editors are locked temporarily, affected disk fingerprints and normalized text are checked, and queued edits, read-only state, conflicts or an in-flight auto-save stop the operation. An unrelated workspace draft does not block image operations and is neither saved nor rewritten by them.

Image moves also inspect local editor text, so image references newly added to an unsaved workspace draft cannot be missed by a disk-only preview. An inert sanitized render identifies Markdown, shared-reference and HTML images; code examples are excluded. Relative targets are compared inside the workspace without granting file access. Newly affected drafts enter the same preflight and are rejected until saved. A local reference still omitted from the confirmed disk plan after preflight also stops the move, rather than assuming the native scanner will rewrite it. All mounted editors stay locked through image operations to prevent the affected reference set from changing during asynchronous native work, then regain their previous input state.

Each native request includes the confirmed image preview and approved fingerprints. The native layer validates each snapshot against an authorized open document inside the workspace, rebuilds the exact preview, and rejects missing or stale approval before touching images or documents. A body-only external edit invalidates the fingerprint even when the reference preview is unchanged. Write previews fail on Markdown documents exceeding the existing 4 MiB scan bound, containing NUL, or using unsupported encoding; they no longer silently skip those files and present a partial reference plan as complete. Read-only image diagnostics keep their existing bounded scan policy.

Successful operations return changed document paths and local UTF-16 changes with new disk fingerprints for approved open documents. Positions exclude the BOM and account for normalized CRLF, while disk writes retain BOM, line endings and all bytes surrounding link targets. The UI applies one isolated Markdown transaction per affected editor and marks that revision saved, preserving the editor instance, prior history and recovery. Markdown, reference definitions and supported quoted HTML image sources share this path.

Image relocation uses an exclusive move so a destination appearing after preview cannot be overwritten. Copy and consolidation retain exclusive creation, atomic fingerprint-checked document saves and rollback. Move rollback also refuses to overwrite a reappearing original path and reports an incomplete rollback if necessary. Copy and consolidation preserve original image files; consolidation retains its collision-name allocation and exact preview check.

## Consequences and verification

Image filesystem operations are not part of Markdown undo. Undo restores the previous link text as a dirty edit; after moving an image, an undone reference may therefore point to its former path. Further save uses the new document fingerprint. References outside the authorized workspace remain outside the scan and rewrite scope.

Rust regressions cover all three approved open-document operations, Unicode/emoji offsets, BOM/CRLF, retained image bytes and HTML layout, stale body snapshots, missing approval, changed previews, destination races, incomplete scans and rollback after a disk change. Browser regressions exercise clean open editors, local undo/redo and subsequent save, unrelated workspace drafts, dirty/external conflict refusal, local-only image references and editor unlocking. Shared-module regressions check that locking an unrelated draft does not approve or rewrite it. The native workflow first refuses a new unsaved image reference, then runs move, copy and consolidation in sequence against actual files and checks synchronized source, image bytes, undo/redo, recovery, subsequent saving and an unrelated draft.
