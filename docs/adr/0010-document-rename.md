# 0010: Rename an open document without saving its editor contents

- Status: Accepted
- Date: 2026-09-29
- Update: [0016](0016-synchronize-open-document-links.md) supersedes the restriction on rewriting saved open documents during same-directory rename. Other decisions below remain in effect.

## Decision

The file menu and command palette expose a same-directory rename for a saved, authorized Markdown document. Untitled, recovery-only and read-only sessions cannot use it. The filename dialog preserves the extension when none is supplied and validates names before submitting; the native boundary independently rejects path components, reserved names and invalid extensions.

The native command requires the current disk fingerprint and an authorized source path. Moving a file never replaces an existing destination, including one created after validation. A successful rename relocates the native authorization and recent-file path. The UI updates session paths without saving editor text or changing dirty revisions, undo history or selection; recovery follows the new path. Recovery snapshot deduplication includes the file path so an existing dirty snapshot is refreshed even when the text revision remains unchanged. A file-tree refresh failure is reported after recording the successful relocation.

For an active authorized workspace, the application previews same-directory link changes. The command verifies the expected preview again before applying the existing bounded link rewrite and rollback workflow. Same-directory renaming permits an open source file while retaining the guard against rewriting any open document, including the source. General workspace moves continue to require closing source documents. Open documents requiring rewritten contents must be closed first; pending edits are never overwritten by a filesystem rewrite. Ordinary Windows filename-case changes do not need a workspace link rewrite. Without an open workspace, only the selected file is renamed; other files are not scanned for links.

## Consequences

The current file can be renamed while it has unsaved edits when its own contents do not need a link rewrite. Saving afterward writes to the new authorized path. External modifications, target collisions, stale link previews and truncated scans stop the operation. Renaming is a filesystem operation and is not part of the Markdown undo history; content edits remain undoable. Related files outside the authorized workspace cannot be discovered or updated.
