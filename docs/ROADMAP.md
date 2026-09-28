# Roadmap

2026-09-28 update: [0.1.1](RELEASE_NOTES_0.1.1.md) is released with the GitHub feedback entry. Feedback-driven fixes wait for actual reports. All four experience improvements are authorized for 0.2.0; active status is tracked in the [post-release plan](POST_RELEASE_PLAN.md). The first-release milestone and manual evidence below remain historical.

## Current status — 0.1.0 delivered

Updated: 2026-09-28. [0.1.0 for Windows x64](https://github.com/filexchen93/MDEditor/releases/tag/v0.1.0) was published on 2026-09-24 from source commit `8aa38382dafb84deaab594cfd733e7fa06d6d0e0`. Its cross-platform CI passed all 12 jobs; the subsequent documentation commit `25c5313` also has a [successful CI run](https://github.com/filexchen93/MDEditor/actions/runs/36020847306). See the [release record](RELEASE_NOTES_0.1.0.md) for the artifact and evidence.

M0–M3 are complete. M4–M6 are **delivered and closed for the first-release phase**. On 2026-09-28 the maintainer explicitly decided to stop the remaining manual acceptance work and use actual user experience to guide subsequent fixes. Closure records this delivery decision; it does not claim that unperformed system IME, physical-keyboard, display or installed-package checks passed. The old manual checklists remain historical references, not active blockers or tasks to resume.

Subsequent behavior changes retain the automated gates in `CONTRIBUTING.md`, with regression coverage for reproducible user reports. The [post-release plan](POST_RELEASE_PLAN.md) owns active work and candidate improvements. The milestone scope and dated implementation records below explain how 0.1.0 was built; their original acceptance criteria are historical.

## M0 — Engineering and quality baseline

Workspace, typed linting, formatting, package builds, React/Vite/Tauri shell, unit and E2E harnesses, official specification fixtures, performance inputs, ADRs, CI and project governance. The web baseline and native Windows build are verified.

## M1 — Reliable source editor

Single-document CodeMirror editor, new/open/save/save-as, byte-preserving UTF-8 and UTF-8 BOM codecs, LF/CRLF and final-newline retention, atomic replacement, external-change detection, crash recovery, recent files and settings. Exit gate: every supported round trip is byte-identical and fault injection never corrupts the original.

Status: **complete**. Source editing, session revisions, new/open/save/save-as, supported byte-level round trips, path authorization, external-change refusal, atomic replacement, application-data crash recovery, recent files, and persistent font-size/line-wrapping settings are implemented. Windows fault injection covers every pre- and post-replacement boundary and verifies that the target is always either the complete old content or the complete new content. The full web and native quality gates pass.

## M2 — Progressive rendering

Incremental Lezer decorations for headings, emphasis, links, quotes and lists; image widgets; code highlighting; source/hybrid toggle; dedicated Chinese IME coverage. Exit gate: rendering mode never mutates text and composition/selection/undo remain stable.

Status: **complete**. The hybrid layer derives viewport-bounded decorations
from Lezer's incremental tree for headings, emphasis, links, quotes, lists and
code, mounts protocol-filtered image widgets, and highlights fenced JavaScript,
TypeScript, JSON, HTML and CSS. Source/hybrid reconfiguration preserves the
canonical document, selection and history. Chromium IME coverage commits mixed
Chinese, Latin, punctuation and emoji exactly once while keeping widgets stable;
undo and redo are verified. The 1/10 MiB browser benchmark and all web/native
quality gates pass.

## M3 — Common enhancements

GFM table and task interactions, outline, KaTeX, Mermaid, tabs/workspaces, export, themes and configurable shortcuts. Complex renderers must fail independently of source editing and save.

Status: **complete**. The editor uses its declared GFM parser in both
source and hybrid modes. Task markers become accessible, undoable checkboxes in
hybrid mode; tables can be inserted from the toolbar and navigated across every
cell with Tab / Shift+Tab, with a new row created after the final cell. These
interactions edit only canonical Markdown transactions and have dedicated unit,
browser, Unicode-offset and empty-cell coverage. The document outline derives
all ATX and Setext headings from the complete syntax tree in cancellable 20 ms
time slices, excludes headings inside fenced code, and supports source-focused
jump navigation with live updates. KaTeX and Mermaid fenced blocks load in
separate browser chunks and render through an abortable interface; input bounds,
strict renderer settings and post-render SVG filtering contain each failure in
its own text-only fallback without changing source or history. The tab workspace
keeps a separate CodeMirror instance, selection, undo history and document
session for every open file; dirty closes require confirmation, duplicate paths
activate their existing tab, and a versioned recovery workspace atomically
captures every dirty tab while migrating legacy single-document snapshots.
Standalone HTML export derives GFM output from the current editor state, applies
an explicit element and attribute allowlist plus URL protocol checks, and embeds
a restrictive CSP with print-ready styling. Desktop exports use a native save
dialog and atomic replacement; the same sanitized document drives the system
print dialog for PDF output. Export never changes source, revisions or save
state. Paper, dark and system themes share a complete semantic color-token
layer across the shell, source editor, hybrid widgets and export. Six persisted
application shortcuts are configurable from validated choices; conflicts are
rejected, and editor preferences reconfigure without replacing the document,
selection or undo history. Unit, browser, production-build and native atomic
write gates pass.

## Future direction — Typora-class capability

The project remains open source under GPL-3.0-only, and its Markdown product
capability is expected to reach the level of a mature desktop editor. The
benchmark and implementation decisions are maintained in
[Typora capability parity plan](TYPORA_PARITY_PLAN.md).

Commercial use is permitted by GPLv3. Paid services and release infrastructure are
not part of this goal. Signing, automatic updates, release channels, accounts,
commercial licensing and automated publication remain deferred.

## M4 — Typora-class single-document authoring

Status: **delivered and closed for 0.1.0**. Single-document authoring is implemented; further experience improvements are driven by user feedback. Historical implementation evidence follows.

Progress: the first M4 command slice is implemented. A shared CodeMirror
transaction layer now formats bold, italic, strikethrough, inline code, links,
images, H1-H3 headings, blockquotes, ordered/unordered/task lists, fenced code
and KaTeX blocks, horizontal rules and starter tables. Legacy task/table entry
points delegate to the same command path. The same toolbar now inserts a
standalone `[toc]` marker as one undoable transaction; its existing preview and
export remain derived from canonical Markdown.
It supports empty and multiple selections, Unicode, repeat-to-toggle behavior,
CRLF serialization and one-step undo. The application exposes every command in
an accessible keyboard-navigable toolbar and provides Ctrl/Command+B, I and K.
The first live-preview slice also hides derived delimiters for inactive headings,
emphasis, strikethrough, links, quotes, lists and code, then restores the exact
source marks when a cursor or selection enters their owning structure. List
markers retain a readable visual replacement, selection changes do not edit the
document, and composition continues to use the existing IME-safe refresh path.
Inactive images now replace their Markdown with a protocol-filtered preview;
tables use the shared sanitized GFM renderer with preserved column alignment;
and KaTeX/Mermaid blocks replace duplicate source with their isolated preview.
Every preview is keyboard focusable and expands the exact canonical source on
click, Enter or Space. A versioned MarkdownProfile now drives a shared extension
derivation layer for YAML front matter, `[toc]`, GitHub alerts, footnotes,
`$...$`, `$$...$$` and Mermaid. The editor consumes those ranges for reversible
live previews, while Marked extensions and the DOMPurify boundary render the
same constructs into safe HTML with TOC anchors and footnote backlinks. The
1/10 MiB editor benchmark remains within budget. A canonical GFM table model
now powers single-transaction row/column insertion, deletion and movement plus
four alignment modes, with accessible UI controls and safe boundary rejection.
Find/replace now has a localized application entry point with case, whole-word,
regular-expression and replace-all coverage. The outline supports filtering and
subtree folding, while cancellable document and selection statistics report word,
character and line counts plus reading time. Persisted focus mode dims only
viewport lines outside the active syntax block; typewriter mode recenters the
canonical selection without editing it. Optional Markdown marker pairing wraps
selections, skips closing markers and remains a single undoable transaction.
The complete web gate passes with 106 unit tests, 25 Chromium scenarios and no
1/10 MiB benchmark breaches. One continuous browser scenario drives hybrid
authoring, recovery, save-as and HTML export through a Tauri IPC contract mock
while asserting that every stage consumes the same canonical Markdown. The
Windows Rust 1.98.0 format, Clippy and native test gates pass locally, including
seven atomic-write, external-change, recovery, HTML-export and isolated-data-root tests. At that checkpoint, real-window and cross-platform validation were still pending. Cross-platform CI subsequently passed on the released revision; the remaining first-release manual work was retired by the maintainer on 2026-09-28.

Windows now also passes three embedded-WebDriver scenarios in the built Tauri
WebView: continuous editing with exact latest-snapshot recovery after reload,
real BOM/CRLF file saving through a Chinese path with external-change overwrite
refusal, and typewriter-mode caret centering in a long document while the full
source remains exact. Each run has isolated recovery/files and a Windows
WebView profile. The test-only capability is inline in the separate build configuration,
and CI checks that the normal build works without the optional plugin. Native
CI covers all three targets and retains failure diagnostics. These tests use
synthetic DOM input and intercept print; they do not certify OS IME input or native dialogs. Later cross-platform runs passed; incomplete manual evidence is retained as history. See
[native acceptance](../tests/native/README.md).

Checkpoint on 2026-09-06: the latest Web quality check and all 25 browser
scenarios pass. A benchmark run alongside a Rust rebuild recorded 10 MiB
dispatch-to-paint P95 of 544 ms against the 500 ms limit; an isolated rerun
passed at 420.2 ms with no breaches, confirming resource contention caused the
earlier result. After moving the test capability inline, the normal Cargo build,
native test build and all three Windows continuous-run native scenarios pass on
the final configuration. See [the pause checkpoint](M4_PROGRESS.md) before
continuing.

The same Windows run now also passes a two-phase process restart check: one
application process persists exact Unicode Markdown and exits, then a newly
launched process restores that source from the isolated native recovery store.
The retired Windows system-IME and native-dialog checklist is defined in the
[manual acceptance checklist](M4_WINDOWS_MANUAL_ACCEPTANCE.md). The dedicated
`pnpm test:native:manual` launcher builds a non-WebDriver application identity,
isolates application/WebView data, seeds a BOM+CRLF Chinese-path fixture and
records artifact hashes without touching production notes or application data.

Original exit criterion (historical): the documented single-file writing scenario can be completed in live
preview without falling back to source mode, and every operation remains a
reversible edit of canonical Markdown text.

## M5 — Folder, link and image workflows

Status: **delivered and closed for 0.1.0**. Implemented since 2026-09-08: native explicit-root
authorization, bounded recursive enumeration and watching,
traversal/symlink/type guards and a filterable virtualized file list that opens
nested Markdown into existing tabs. See [M5 progress](M5_PROGRESS.md) and
[ADR 0008](adr/0008-authorized-folder-workspace.md). The planned code paths are
implemented; the remaining first-release manual work was retired on 2026-09-28. Existing automated coverage remains in use.

The mutation increment now creates Markdown documents and directories, and moves,
renames or recursively copies entries with relative-path, existing-parent,
symlink, bounded-traversal, partial-rollback and no-overwrite guards. Moving an
open clean document also migrates its save capability and tab/recent path.
Recoverable deletion now requires explicit confirmation and sends only closed
entries to the system recycle bin; closing a tab releases exact-file authority,
and both UI and native layers reject deleting an entry containing an open file.

Fuzzy quick open now ranks Markdown paths from the authorized listing. Global
search supports case, whole-word and regular-expression modes, streams bounded
native batches, can be cancelled during traversal, ignores binary/oversized
inputs and opens results at UTF-16-safe line/column positions. Root replacement
or revocation cancels outstanding native searches.

Modifier-click and `Mod-Enter` link navigation now resolve current-document
headings, open percent-encoded local Markdown targets only through the active
authorized root, and hand only `http`, `https` and `mailto` URLs to a scoped
system opener. Unsupported schemes, path escapes, symlinks and non-Markdown
targets are rejected.

The first asset-import increment now selects AVIF/GIF/JPEG/PNG/WebP through the
system picker, copies up to 64 MiB into root-level `assets` without overwriting,
allocates deterministic suffixes for collisions, verifies source stability and
inserts a percent-encoded document-relative Markdown reference as one undoable
editor transaction. Local images are now resolved through a 16 MiB bounded,
document-relative native read under the active authorized root. Clipboard and
file drop ingestion reuse the same policy, validate binary signatures and
insert successful batches in order. A bounded read-only workspace scan now
reports missing or unpreviewable local inline image references, skips code and
remote/data targets, and opens each result at its UTF-16-safe source position.
Image move/rename now previews affected references, requires confirmation, then
rescans and atomically rewrites only parsed target spans with external-change
and rollback guards; referenced documents must be closed during the operation.
Image recycle-bin deletion separately previews every remaining reference and
requires the execution-time rescan to match that confirmed list exactly.
Markdown document and directory moves now preview and atomically update links
crossing the moved boundary, including relocated Markdown and image targets;
internal links that move together remain stable, and no-op plans preserve the
existing clean-open-tab relocation behavior.
Single-image copy can now preserve the source while previewing and atomically
switching confirmed references to a create-new destination.
Bulk image consolidation copies each unique referenced image into a selected
directory with deterministic no-overwrite names, then applies the exactly
confirmed repository-wide reference plan with atomic rollback.
Auto-save now defaults off and offers 2/5/10/30-second idle delays. It writes
only named writable dirty documents through the existing fingerprint-checked
atomic save path, leaves untitled drafts in recovery, and pauses a tab after any
background failure until manual save resolves it.

- Add an explicitly authorized folder workspace with a virtualized file tree,
  file operations and filesystem watching.
- Add fuzzy quick open and cancellable cross-file search with bounded native
  traversal.
- Support internal headings, local Markdown files and external URL navigation.
- Keep picker, clipboard and drag/drop imports on the shared `assets` policy
  and portable relative-link guarantees.
- Broken-link inspection, reference-aware image move/copy and bulk
  consolidation, plus document/directory move rewriting are complete.
- Conservative configurable auto-save now retains fingerprint checks and
  recovery snapshots for untitled or still-dirty documents.
- Add an ADR and adversarial tests for authorized roots, path traversal, symbolic
  links, conflicts and partial failures.

Original exit criterion (historical): a real documentation repository with Chinese paths, nested Markdown
files and local images can be searched, edited and recovered without data loss or
access outside the approved root.

## M6 — Output fidelity, themes and manual distribution

Status: **delivered and closed for 0.1.0**. Implemented since 2026-09-14: the shared-output slice separates the
sanitized semantic body from the standalone HTML shell. The application now
exports styled and unstyled HTML from the same Markdown profile and sanitizer;
unstyled output omits presentation CSS and tightens its CSP accordingly. Print
continues to use the styled form of that same pipeline. Relative local images in
authorized workspace documents are resolved through the guarded native image
boundary and embedded in all three derivatives; a failed read aborts before any
output is written. KaTeX math is validated as native MathML, while Mermaid now
reuses the strict live renderer and sanitized pure-SVG boundary; invalid formulas
or diagrams fail before writing. A versioned benchmark now checks editor, styled
HTML and print semantics on every platform and keeps reviewed Windows Chromium
visual baselines for those three surfaces. The export panel also persists
A4/Letter, portrait/landscape and 10/20/30 mm margin choices as a controlled
`@page` rule without adding CSS to unstyled HTML. PNG export now rasterizes the
same sanitized styled document at a persisted 1x or 2x scale, rejects remote
images, enforces frame and pixel bounds, and passes its benchmark visual baseline
plus native signature/size/atomic-write checks. Page-break controls now combine
an undoable, Typora-compatible document marker with an optional persisted rule
that starts later H1 sections and footnotes on a new printed page. Persisted PDF
header/footer templates use Chromium page-margin boxes with safe document-title,
current-page and total-page variables; a generated four-page PDF has passed
first/last-page visual review. See [M6 progress](M6_PROGRESS.md).

Windows WebView2 capability verification found that Chromium 152+ no longer
applies native spelling markers to CodeMirror 6 editing hosts. A persisted,
default-off fallback now lazily loads bundled US/UK English Hunspell dictionaries,
checks only visible prose outside code/HTML/link destinations, and offers
undoable corrections from the misspelling tooltip.

The optional Pandoc DOCX adapter is now implemented as a bounded native
integration: it sends only offline, sanitized unstyled HTML, detects whether the
external binary is available, links to the official installation guide when it is
missing, and runs conversion in `--sandbox` mode before atomic destination write.

Local CSS files can now be installed as document themes, with rules scoped to
the document in the editor and styled exports. A separate trusted-CSS setting
requires an explicit acknowledgement. Hybrid mode also previews a conservative
subset of inline and block HTML through the shared sanitizer. Unsafe tags and
attributes remain visible as source; activating a preview restores the exact
source range. A narrow-window forced-colors Chromium check now covers editor and
panel containment plus keyboard access; incomplete Windows system display checks were retired on 2026-09-28. An automated axe audit also covers the main authoring surfaces,
settings, export, hybrid previews, outline/search and dark theme; fixes to
tablist structure, the page heading and editor scroll focus are in place.
The workspace now uses version 0.1.0 throughout its manifests. An unsigned
Windows x64 NSIS release-mode installer builds with the configured icon and
executable metadata. Native WebView axe checks now cover the authorized folder
workflow, creation and management forms, quick open and global search. A
clean-commit release was subsequently published with its checksum and passing CI. The incomplete formal installed-package acceptance record is historical and is no longer a first-release blocker.

- Use one rendering pipeline for live preview, styled/unstyled HTML, image and
  print/PDF output, including footnotes, TOC, alerts, math, Mermaid and local
  images.
- Keep the verified offline spellcheck, scoped theme and safe HTML contracts
  under regression coverage.
- Retain the native display acceptance checklist for optional targeted diagnosis; completing the first-release checklist is no longer planned.
- Keep the Windows x64 bundle version and metadata aligned, then follow
  [Manual unsigned distribution](MANUAL_DISTRIBUTION.md) for local builds,
  checksums, smoke tests and manual upload.

Original exit criterion (historical): the benchmark document is structurally and visually consistent in the
editor, HTML, image and PDF outputs, and an unsigned Windows installer can be
reproduced from a versioned commit and smoke-tested on a clean environment.
Signing, updates and automated publication are explicitly not required.

## Deferred for the personal-open-source phase

- Code signing, certificate/key management, Apple notarization and OS trust
  programs.
- Built-in automatic updates, stable/preview channels and rollback infrastructure.
- Automated release publication, formal release trains and commercial support.
- Accounts, licensing, payments, telemetry and growth infrastructure.
- Real-time collaboration, hosted cloud sync, mobile clients and AI writing.
- A plugin marketplace or execution of arbitrary third-party code. The existing
  permissioned plugin contract remains available for future concrete needs.
- Exact replication of every Typora legacy feature or every Pandoc export format.
