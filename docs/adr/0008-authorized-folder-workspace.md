# 0008: Explicitly authorized folder workspace

- Status: Accepted
- Date: 2026-09-08

## Context

M5 introduces recursive repository browsing, search, file operations and asset
management. A folder picker grants broader authority than the existing
single-file picker, so treating a returned path as a general filesystem handle
would make path traversal, symbolic links and stale recovery state capable of
escaping the directory the user selected.

## Decision

The native process keeps the canonical path of the one folder most recently
selected through the system folder picker. Folder commands accept that exact
authorized root plus relative child paths; they reject absolute paths, parent or
special path components, symbolic links, non-files and canonical results outside
the root. Recursive traversal is depth- and entry-bounded, sorted
deterministically and does not follow symbolic links.

Opening a Markdown document through the workspace separately grants the existing
per-file save authority after the file has passed containment, type and size
checks. Closing a workspace revokes folder authority but does not revoke save
authority for documents already opened in tabs. Recovery snapshots and recent
files never restore folder authority after a process restart. If enumeration of
a newly selected folder fails, its authority is not recorded.

The first slice is deliberately read-only at folder scope: it can enumerate,
watch, refresh and open Markdown documents. The active native watcher is replaced
with the authorized root and dropped when that root is closed. Renderer event
subscriptions validate the exact root and coalesce bursts before re-enumeration.
Mutating operations, search and asset imports must reuse this boundary and add
operation-specific conflict and rollback rules.

Creating an entry resolves and canonicalizes its existing parent before touching
the destination, rejects special components and symbolic-link parents, and uses
create-new semantics. Markdown creation restricts extensions to the supported
document set. Creation failures remove only an entry created by that operation;
an existing path is never opened for writing or cleanup.

Move and copy reuse the same destination boundary and never replace an existing
entry. A directory cannot target its own descendant. Recursive copies are
bounded, reject symbolic links, stream individual files with source-stability
checks and remove only the newly created destination if any step fails. Moving
an opened file or directory rewrites descendant exact-file capabilities; the UI
also relocates clean tabs and refuses operations over dirty open documents.

Deletion is recoverable-only: after explicit confirmation it delegates to the
operating system recycle bin and never falls back to permanent removal. Closing
a document tab releases its exact-file capability. The UI rejects deletion when
an affected document is open, and the native process repeats that check while
holding the authorization lock so a renderer race cannot delete an authorized
open document. Successful deletion also removes descendant recent-file entries.

Quick open is a renderer-only ranking over the bounded listing already returned
by the native process. Cross-file content search is native and revalidates the
exact authorized root. It traverses deterministically without following links,
streams batches of 50, and bounds query length, regex size, depth, entries,
per-file bytes and total matches. Non-Markdown, invalid UTF-8 and NUL-containing
files are ignored. Each active request has an atomic cancellation token checked
at entry, line and match boundaries; closing or replacing the authorized root
cancels and removes its requests. Renderer events carry unpredictable request
IDs so stale batches cannot replace results from a newer search.

Local Markdown navigation is another folder-scoped operation. The renderer
supplies the already-open source document's relative path and the raw link;
native code resolves it relative to that source, percent-decodes and validates
each component, repeats the no-symlink/canonical containment/type/size checks,
and grants exact-file authority only after success. Absolute paths, root
escapes, encoded separators, query strings and non-Markdown targets are not
accepted. Heading fragments are returned separately for the editor to reveal.

External URLs do not use folder authority. The renderer accepts only `http`,
`https` and `mailto`, and the Tauri capability repeats that allowlist for the
system opener. Other schemes are blocked before invoking the plugin.

Picker-based image import combines explicit source selection with existing
folder authority for its destination. It accepts only ordinary supported image
files up to 64 MiB, rejects selected symbolic links, creates only root-level
`assets`, and reserves a non-colliding destination with create-new semantics.
Copying is bounded and followed by source length/mtime and destination sync
checks; failures remove only the destination created by that attempt. The
renderer receives a percent-encoded path relative to the source Markdown
document and inserts it through the canonical editor transaction path.

Local image preview uses the same relative-link resolver and never exposes an
ambient file URL to the webview. It repeats document-relative containment,
no-symlink and type checks, imposes a smaller 16 MiB read limit, and returns a
raster data URL. Relative previews stop resolving after folder authority is
revoked; already-open external HTTP(S) and safe embedded data images do not use
this filesystem capability.

Clipboard and drag/drop ingestion transfer bytes rather than granting a new
source path. Renderer MIME and filename metadata are advisory only: native code
requires a single filename component, a payload no larger than 64 MiB, and a
matching PNG/JPEG/GIF/WebP/AVIF signature before using the same collision-safe,
create-new `assets` destination. A successful multi-file batch is inserted in
order; already completed imports remain explicit if a later item fails.

Broken-image inspection is a read-only folder-scoped operation. It reuses the
bounded workspace enumeration and document-relative image resolver, reads only
Markdown files up to the existing per-file search limit, and caps diagnostics
at 2,000. Remote and data URLs plus fenced, indented and inline code are skipped.
Each diagnostic identifies an authorized source document and UTF-16 line/column;
opening a result still passes through the normal document authorization path.
The scan never rewrites references or grants authority to an image target.

Image move/rename is a separate preview-and-apply operation. Preview validates a
nonexistent same-type destination and lists parsed references with their new
document-relative targets. Apply repeats the scan, rejects truncated plans and
any referenced Markdown document that still has exact-file authorization, then
moves the image and fingerprint-checks every atomic document replacement. A
failure rolls back completed replacements and the image path; rollback failure
is reported explicitly. Only target byte ranges are replaced, so encoding,
line endings and surrounding Markdown remain unchanged.

Reference-aware image copy reuses that preview but retains the source. Apply
creates the destination exclusively, rejects open affected documents, and
fingerprint-checks the same target-only Markdown rewrites. If any rewrite fails,
completed documents are restored and only the newly created copy is removed;
an incomplete rollback is reported explicitly.

Bulk image consolidation builds one deterministic plan for every valid local
inline image reference outside a selected workspace directory. A unique source
is copied once, existing names and planned case-insensitive collisions receive
numeric suffixes, and sources above 64 MiB are rejected. Apply rescans and
requires exact equality with the confirmed plan before creating anything. It
then creates destinations exclusively and fingerprint-checks all document
replacements; failure restores changed documents and removes only files and an
empty directory created by that transaction.

Image deletion remains recoverable-only but has a stricter preflight than other
entries. The renderer confirms a bounded list of exact source references. The
native command repeats that scan and compares the complete ordered list before
sending the image to the recycle bin; any reference change or truncation aborts
the operation and requires renewed confirmation. The renderer refuses this
operation while any workspace document is dirty, since a disk-only scan cannot
truthfully account for unsaved references.

A Markdown file or directory move can opt into reference-aware preview and
apply. Native scanning includes links whose Markdown source or Markdown/image
target crosses the moved boundary, while excluding code and URI schemes. Links
whose source and target move together require no rewrite. Apply requires every
affected and relocated Markdown document to be closed, repeats the scan, then
uses fingerprint-checked atomic replacements and rollback around the move.
Oversized, NUL-containing or invalid UTF-8 Markdown aborts this safety-critical
scan instead of being skipped. A plan with no updates continues through the
ordinary relocation command so clean open tabs keep their editor history.

## Alternatives considered

- Authorize every descendant path during enumeration: rejected because a large,
  stale capability set is difficult to revoke and can accidentally survive
  rename or link changes.
- Trust canonicalization only at the final target: rejected because an
  intermediate symbolic link can redirect traversal outside the selected root.
- Persist authorized roots with recovery state: rejected because restored UI
  state is not renewed user consent for filesystem access.
- Expose unrestricted filesystem APIs to the webview: rejected because it turns
  renderer compromise into ambient filesystem authority.

## Saved open documents during reference-aware moves (2026-10-01)

[ADR 0017](0017-synchronize-workspace-document-moves.md) supersedes the closed-document restriction for reference-aware Markdown file and directory moves above. Apply verifies the confirmed preview and explicitly approved fingerprints, returns local editor changes and unchanged path relocations, and moves exact-file capabilities. Dirty or conflicting affected documents remain protected. Image move/copy/consolidation retain their separate policy.

[ADR 0018](0018-synchronize-workspace-image-operations.md) subsequently supersedes the closed-reference requirement for image move/copy/consolidation. The confirmed preview and authorized fingerprints are rechecked before mutation; saved open editors receive isolated local changes. Unrelated drafts remain untouched. Image write previews now reject incompletely scanned Markdown files instead of silently skipping them, and image relocation uses an exclusive move.

## Consequences

Workspace traversal and document opening have a small, testable native contract.
Users must reselect a folder after restarting the application, and symbolic-link
content is intentionally absent. Very large or unusually deep repositories fail
with a clear bound instead of consuming unbounded memory. Future file operations
must work with relative paths and cannot bypass the authorized-root registry.

## Review conditions

Review before supporting multiple simultaneous roots, following symbolic links,
persisting folder access across restarts, exposing folder capabilities to
plugins, or adding a platform-specific persistent access-token mechanism.
