# 0016: Synchronize links in saved open documents during rename

- Status: Accepted
- Date: 2026-10-01
- Supersedes: the open-document rewrite restriction for same-directory rename in [0010](0010-document-rename.md)
- Extension: [0017](0017-synchronize-workspace-document-moves.md) applies the same protection to general workspace document and directory moves.

## Decision

Same-directory file rename can update links in saved open documents, including self references. The existing preview, user confirmation, authorized workspace boundary, bounded scan, exclusive destination creation, fingerprint-checked atomic writes and rollback remain in place. General workspace moves and image operations retain their existing open-document restrictions.

The UI refuses affected documents with unsaved edits or a read-only session. After confirmation it temporarily makes affected editor hosts inert, rereads the authorized disk files and compares both the fingerprint and normalized text against the editor. It sends the expected fingerprints with the rename request. The native command accepts only paths already authorized inside the selected workspace; the rewrite plan must match each affected open document's expected fingerprint before moving anything. A body-only external change invalidates approval even when the link preview is unchanged.

Native results include new paths, disk fingerprints and exact local changes for open documents. Change offsets count UTF-16 units in the BOM-free, LF-normalized editor document; disk rewriting preserves BOM, line endings and all other bytes. Offset conversion walks forward through sorted edits. The UI applies each document's changes as one isolated undo transaction and records the resulting revision as saved. It retains editor instances, selection mapping and existing history. Undo restores the previous link text and marks the document dirty, with the new disk fingerprint still protecting its next save.

## Limits and verification

The filesystem rename itself is not undone with the Markdown transaction. A dirty source document may still be renamed if its own content needs no link rewrite, as specified in 0010. Dirty affected documents must be saved first; this change does not perform an automatic merge. No references outside the authorized workspace are discovered.

Rust tests exercise stale snapshots before mutation, self and inbound references, Chinese/emoji offsets, multiple changes, BOM/CRLF and exact resulting fingerprints. Browser tests cover clean self-reference synchronization, undo and subsequent saving, cancellation, dirty-document refusal and truncated scans. Native WebView coverage exercises open inbound and self-reference updates through real disk writes, recovery and undo. Native-test builds automatically confirm this specific rename prompt; production builds retain the ordinary confirmation dialog.
