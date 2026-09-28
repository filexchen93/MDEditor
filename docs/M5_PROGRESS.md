# M5 progress: folder, link and image workflows

## 2026-09-28 — delivered and closed for 0.1.0

Folder, link and image workflows shipped in the 2026-09-24 Windows release. The maintainer has stopped the remaining first-release manual acceptance work and will use actual user feedback for subsequent fixes. This closure does not certify unperformed OS picker, clipboard/drop, recycle-bin or other system checks. See the [release record](RELEASE_NOTES_0.1.0.md) and [post-release plan](POST_RELEASE_PLAN.md).

The implementation and checkpoint evidence below are historical; their old pending items are not active tasks.

## Historical checkpoints

Last updated: 2026-09-14

M5 is in progress. Its first vertical slice can select one folder through the
native system picker, enumerate and watch a bounded recursive tree, display a
virtualized and filterable file list, refresh or revoke the workspace, and open
nested Markdown files into the existing tab/session/save workflow.

## Completed slice

- The Rust boundary records only the canonical root returned by the folder
  picker and does not persist that authority across application restarts.
- Enumeration is sorted, limited to 20,000 entries and 64 directory levels, and
  skips symbolic links.
- Document opening accepts only normal relative paths below the authorized root,
  rejects symbolic-link traversal and non-Markdown files, and limits documents
  to 32 MiB.
- Folder authority is recorded only after successful enumeration. Closing still
  revokes authority if the selected directory was renamed or removed externally.
- A native recursive watcher reports external filesystem changes. The UI
  validates the event root, coalesces event bursts for 180 ms and refreshes from
  the authorized native boundary; changing or closing the root disposes the old
  subscription and native watcher.
- The React file list uses fixed-row virtualization, path filtering and explicit
  disabled states for files that are visible but not yet editable.
- Opening a workspace document grants the existing exact-file save capability;
  closing the workspace leaves already-open tabs usable.
- Users can create a Markdown document or one directory beneath an existing
  workspace directory. Creation accepts only normal relative paths, rejects
  symlink parents and unsupported document extensions, uses create-new semantics
  and never overwrites an existing entry. A new document receives exact-file
  save authority and opens immediately in a tab.
- Files and directories can be moved/renamed or copied to another validated
  relative path without overwriting. Directories cannot target their own
  descendants; recursive copies are depth/entry bounded, reject symlinks and
  remove their newly created destination on partial failure. Each copied file
  is streamed with before/after source metadata checks.
- Moving an entry migrates exact-file save capabilities, recent-document paths
  and clean open-tab paths. The UI refuses move or copy when the selected file
  or directory contains a dirty open document, so an operation cannot silently
  use an older disk revision.
- Files and directories can be moved to the operating system recycle bin after
  explicit confirmation. There is no permanent-delete fallback. The UI refuses
  deletion while any affected document remains open, closing a tab releases its
  exact-file capability, and the native boundary repeats the open-document
  check before deletion and removes affected recent-document entries afterward.
- Quick open fuzzy-ranks only Markdown files from the already authorized,
  bounded workspace listing. Arrow keys and Enter select a result without
  granting any additional filesystem access.
- Cross-file search performs a fresh, sorted traversal inside the authorized
  root and streams batches of 50 matches to the renderer. It supports case,
  whole-word and Rust-regex modes, caps queries at 512 characters, traversal at
  20,000 entries/64 levels, each read at 4 MiB and results at 5,000. It skips
  symlinks, non-Markdown files, invalid UTF-8 and NUL-containing input.
- Search cancellation is checked while traversing every entry, line and match;
  replacing or closing the workspace also cancels native work. Results include
  UTF-16 line/column positions and open the matching tab at that location. A
  dirty already-open tab remains authoritative in the editor and is explicitly
  identified as potentially different from the searched disk revision.
- `Ctrl`/`Cmd` + click and `Mod-Enter` now activate Markdown links from the
  syntax tree. Fragment links resolve Unicode, duplicate and exported heading
  slugs without rewriting source or creating a second editor state.
- Local Markdown links are resolved natively from the source document inside
  the active authorized root. Each percent-decoded component is revalidated;
  absolute paths, root escapes, encoded separators, symlinks, query strings and
  non-Markdown targets are rejected before a target receives exact-file save
  authority. A valid fragment is revealed after the target tab opens.
- External navigation accepts only `http`, `https` and `mailto`, delegates to
  the operating-system default application through a scoped Tauri opener
  capability, and blocks unsupported schemes before invoking native code.
- The first image-import slice lets an editable workspace document choose a
  local AVIF/GIF/JPEG/PNG/WebP file through the system picker. Native code
  copies at most 64 MiB into a root-level `assets` directory using create-new
  semantics, rejects symbolic links, verifies source stability and removes a
  partial destination on failure.
- Import preserves a Unicode filename, normalizes its extension, allocates
  `-2`, `-3`, and so on for collisions instead of overwriting, and returns a
  document-relative URL with every component percent-encoded. The editor
  inserts that reference as one undoable CodeMirror transaction and refreshes
  the bounded workspace listing.
- Hybrid mode resolves relative image references only through the active
  authorized root and the source Markdown document. Native code repeats
  percent-decoding, containment, no-symlink and supported-type checks, caps
  previews at 16 MiB, and returns a raster data URL; stale async widget results
  are ignored after the preview DOM is destroyed.
- Pasting or dropping one or more supported image files now imports them in
  order through the same native destination policy. The editor prevents the
  browser's default binary paste/drop only for supported image MIME types,
  normalizes unsafe filename characters and inserts each successful reference
  into the originating document.
- The native byte-ingest command does not trust renderer MIME metadata: it
  validates the filename as one component, bounds the payload at 64 MiB and
  checks PNG/JPEG/GIF/WebP/AVIF signatures against the normalized extension
  before reserving and syncing a create-new destination.
- The workspace can now inspect local inline Markdown image references without
  rewriting any document. The native scan reuses the bounded, sorted Markdown
  traversal and the same document-relative preview resolver, skips remote/data
  targets and fenced, indented or inline code, and reports at most 2,000
  missing, escaped, symbolic-link, unsupported-type or oversized references.
  Results carry UTF-16 line/column positions; selecting one opens its source
  document and reveals the exact reference in the editor.
- Moving or renaming a supported image now requests a bounded native reference
  preview before mutation. The UI reports the affected document/reference
  counts and requires explicit confirmation. Execution rescans under the
  current authorization state, refuses truncated plans and referenced documents
  that remain open, preserves each document's newline bytes, and rewrites only
  the parsed target spans to newly encoded relative paths.
- Reference updates use the existing fingerprint-checked atomic save path. If a
  document changes after scanning, completed rewrites and the image move are
  rolled back; incomplete rollback is surfaced explicitly instead of being
  reported as success. Moving an image without references remains supported,
  while changing its file-type extension is rejected.
- A supported image can also be copied to a new same-type path while preserving
  the source and switching every confirmed reference to the copy. This uses the
  same bounded preview and closed-document guard, create-new copy semantics,
  fingerprint-checked document writes and rollback; a failed rewrite restores
  completed documents and removes only the newly created copy.
- The workspace can consolidate every referenced local image outside a chosen
  destination directory in one previewed transaction. Each unique source is
  copied once, existing destination images are skipped, and collisions receive
  deterministic numeric suffixes without overwriting. Apply rebuilds and
  exactly compares the confirmed copy/update plan, creates the directory only
  when needed, limits source images to 64 MiB, and rolls back document writes,
  new copies and a newly created empty directory on failure.
- Deleting a supported image now performs the same bounded exact-reference scan
  before confirmation. The warning lists source positions and explains that
  retained Markdown references will break. The native recycle-bin command
  rescans immediately before deletion and requires an exact match with the
  confirmed list, so a newly added, removed or relocated reference forces a new
  preview instead of being silently ignored. The UI also requires all open
  workspace documents to be saved first because unsaved editor text is not part
  of the disk scan.
- Moving or renaming a closed Markdown document or directory now previews links
  crossing the moved boundary. This covers inbound links to relocated Markdown
  and images plus outbound relative Markdown/image links from moved documents;
  links whose source and target move together remain unchanged. After
  confirmation, native code rescans, rejects open affected or moved documents,
  moves the source, and atomically rewrites only target spans with the same
  fingerprint and rollback protections used by image moves. A Markdown file
  that exceeds the scan limit, contains NUL bytes or is not valid UTF-8 cancels
  the move instead of being silently skipped.
- Fragment-only links remain unchanged, explicit self-links follow a renamed
  file, URI-scheme targets are ignored, and CRLF/LF bytes are preserved. If a
  Markdown or directory move needs no link changes, it deliberately retains the
  prior clean-open-tab relocation path.
- Auto-save is opt-in and defaults off. Users can choose a 2, 5, 10 or 30
  second idle delay. Only dirty, writable documents with an existing path and
  disk fingerprint are saved, using the same encoded bytes, external-change
  fingerprint and atomic native replacement as manual save. Untitled drafts
  continue only through recovery snapshots. A failed background save pauses
  that tab without retrying on later edits; a successful manual save or Save As
  explicitly resolves the pause.

## Current evidence

- On 2026-09-18 the Windows WebView2 153 native suite passed 6/6. Its new
  repository scenario uses the real Rust workspace, image-read, save and search
  commands: it opens Markdown under a Chinese directory containing a space,
  resolves a relative local PNG preview, saves a changed document to disk and
  finds that changed text through native global search. The saved fixture is
  `test-results/native/run-6f5Lff/workspace/中文 指南/下一步.md` (62 bytes,
  SHA-256 `63614ba32d275aca8a541103297d128a347200a91eaa305f45304f5eebb822b2`).
  The WebDriver-only folder selection override is still used; this does not
  certify the OS picker, clipboard/drop, recycle bin or default-app handoff.
- The complete 2026-09-18 frontend gate passed 139 unit tests across 27 files,
  formatting, lint and the production build. An earlier M5 checkpoint passed
  114 unit tests, including file/discovery models, Markdown
  link extraction/heading resolution and imported-image transaction tests.
- Playwright browser contract suite: 43 passed, including Chinese paths, nested
  creation, dirty-document guards, open-tab relocation, refusal to overwrite
  or delete open documents, recoverable deletion confirmation and event-driven
  external-file refresh, fuzzy quick open, streamed results, cancellation and
  result navigation, plus internal, local, external and blocked-scheme link
  navigation, picker-image copy/reference insertion, clipboard paste/file drop,
  broken-image inspection with source navigation, confirmed image moves and
  copies plus bulk consolidation with reference rewrites, reference-aware recycle-bin deletion, and previewed
  Markdown file and directory moves with inbound/outbound link updates, plus
  opt-in named-file auto-save, recovery-only untitled drafts and conflict pause.
- Rust tests: 30 passed on Windows, including creation/move/copy
  boundaries, authorization relocation/deletion guards, Unicode/literal/regex
  search, mid-stream cancellation, event serialization, percent-encoded local
  link containment, collision-safe Unicode image imports, bounded image-reference
  inspection, image-reference conflict rollback and a real recursive filesystem
  notification; the Unix CI job additionally exercises symbolic-link exclusion.
- Rust formatting and Clippy with warnings denied pass.

## Former remaining M5 work — retired on 2026-09-28

The planned M5 code paths are implemented. Native folder-picker, image picker,
OS clipboard/drop, recycle-bin,
default-application opening and large-repository search behavior, plus the full
Chinese-path repository scenario, were part of the original Windows system manual acceptance gate. The remaining first-release checklist will not be completed; these cases may be revisited only when actual user reports require targeted diagnosis.
