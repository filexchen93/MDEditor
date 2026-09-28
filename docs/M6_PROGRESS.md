# M6 progress: output fidelity, themes and manual distribution

## 2026-09-28 — delivered and closed for 0.1.0

Output features, themes and the Windows installer shipped in the 2026-09-24 release from commit `8aa3838`, with a recorded SHA-256 checksum and successful cross-platform CI. The maintainer has stopped the remaining first-release manual acceptance work and will iterate from actual user feedback. Uncompleted formal input/display and installed-package records are not marked passed. See the [release record](RELEASE_NOTES_0.1.0.md) and [post-release plan](POST_RELEASE_PLAN.md).

The checkpoint evidence below is historical, including earlier statements that publication, CI or clean-commit packaging were pending. Those delivery steps have since completed; the old manual requirements are retired.

## Historical checkpoints

Last updated: 2026-09-18

M6 is in progress. The shared output pipeline now covers styled HTML, unstyled
HTML and print media, including bounded local images, safe rendered math and
Mermaid diagrams. A versioned benchmark exercises the same source across the
hybrid editor and both standalone presentation modes.

## Completed slice

- Styled HTML, unstyled HTML and print/PDF now start from the same Markdown
  profile, extension renderer and explicit sanitization boundary.
- The standalone document shell accepts an already-sanitized body, so later
  Mermaid and local-image resolution can be shared without duplicating Markdown
  parsing or sanitizer policy.
- Styled HTML retains the selected paper/dark presentation and print rules.
- Unstyled HTML contains the same semantic body without an embedded `<style>`
  element or theme attribute. Its CSP tightens `style-src` to `'none'`.
- Unstyled downloads receive a `.unstyled.html` suffix, avoiding ambiguity with
  the styled derivative.
- Both export paths remain disposable derivatives: they do not change source,
  revision, dirty state or recovery behavior.
- Relative local images in an open authorized workspace document are resolved
  through the existing native image boundary and embedded as validated data URLs
  in styled HTML, unstyled HTML and print/PDF. Remote and existing data sources
  are not sent to the filesystem boundary.
- Local-image resolution retains the native containment, symlink, type and 16 MiB
  per-file checks. Export fails before writing when an authorized local image
  cannot be read, and additionally caps embedded output at 512 image occurrences
  and 128 MiB of data-URL characters.
- Mermaid fenced blocks now reuse the live preview renderer's strict Mermaid
  configuration and SVG sanitizer. The sanitized SVG is serialized as a validated
  data URL image, keeping renderer-owned styles out of unstyled HTML while giving
  styled HTML and print/PDF the identical diagram artifact.
- Mermaid output strips scripts, event attributes, external links and remote CSS
  references. A render failure aborts before writing; export also caps each
  document at 64 diagrams and 64 MiB of serialized Mermaid data.
- Inline and block math are converted by the same strict KaTeX configuration to
  native MathML. The export boundary accepts only one `katex` wrapper containing
  MathML, rejects active/remote attributes and embedded foreign content, limits
  each document to 512 expressions and 32 MiB of generated markup, and fails
  before writing when KaTeX rejects an expression.
- Mermaid export uses pure SVG labels rather than `foreignObject`. Its sanitizer
  preserves only same-SVG CSS fragment URLs such as marker references while
  continuing to reject imports, remote/data URLs and script-like CSS.
- `tests/fixtures/m6-output-benchmark.md` is the canonical output fixture for
  front matter, TOC, Alert, inline/block math, footnotes, tables, tasks and
  Mermaid. One browser contract compares its semantic structure in the hybrid
  editor, styled HTML and print media, verifies byte-for-byte source stability,
  and records Windows Chromium visual baselines for all three surfaces.
- The formatting toolbar now inserts a standalone `[toc]` marker through the
  shared CodeMirror transaction layer. The command preserves selected source,
  follows the document line ending, previews through the existing TOC renderer
  and is undone in one step.
- The export panel persists A4/Letter paper size, portrait/landscape orientation
  and narrow/normal/wide margins. Styled HTML and print receive one controlled
  `@page` rule (10/20/30 mm); unstyled HTML continues to contain no CSS.
- Page-break controls now cover both document-authored and automatic pagination.
  The toolbar inserts the portable `<div class="page-break"></div>` marker as one
  undoable Markdown transaction; styled output hides it on screen and applies a
  forced break after it only in print media. A persisted export checkbox can also
  break before every top-level heading after the first and before footnotes.
- Persisted PDF header and footer templates now use Chromium page-margin boxes.
  They support `${title}`, `${pageNo}`, `${pageCount}` and `${totalPages}`, remain
  disabled when empty, and never appear in unstyled HTML or PNG output. Templates
  are limited to 200 characters, reject control characters and escape CSS/HTML
  terminators before entering the application-owned print stylesheet.
- PNG export rasterizes the same sanitized styled document in an isolated frame
  at a persisted 1x or 2x scale and loads its rasterizer only on demand. It uses
  the already-embedded local images and sanitized Mermaid data URLs, converts
  validated MathML to presentation-only KaTeX HTML inside the disposable raster
  copy, and never changes Markdown state.
- Image export rejects remote image sources, times out stalled frame loading,
  limits the raster to 16,384 px high and 64 megapixels, and fails before download
  or native writing. The desktop boundary independently checks the PNG signature
  and 128 MiB byte limit before atomically replacing a user-selected path.
- The optional Pandoc DOCX adapter converts only a sanitized, unstyled HTML
  derivative. The UI preflight rejects scripts, frames, plugin elements and every
  non-embedded image source, so Pandoc never receives a remote or workspace path to
  resolve. The desktop boundary detects the external binary, links to the official
  installation guide when it is absent, runs `--sandbox` in a temporary directory,
  bounds HTML to 160 MiB and DOCX output to 256 MiB, validates the ZIP signature,
  and atomically writes the user-selected destination.
- Windows WebView2 153 was checked before exposing spellcheck. Because current
  Chromium no longer applies native spelling markers to CodeMirror 6 editing
  hosts, the persisted control uses bundled offline Hunspell dictionaries rather
  than presenting a non-functional system switch. English (US) and English (UK)
  are available; `nspell` and the selected dictionary load only after opt-in.
- Spellcheck scans only visible editor ranges, caps each pass at 2,500 candidate
  words and skips inline/fenced code, link destinations, HTML, addresses and file
  paths. Wavy underlines remain derived decorations, and their hover popovers can
  apply one of three suggestions as a normal undoable editor transaction without
  rewriting any other Markdown.
- Document themes can now be installed from local CSS files, selected, replaced
  and removed. The CSS compiler scopes rules to the document surface in both the
  editor and styled output; it bounds size and complexity and rejects remote
  imports, resource URLs and rules that can escape into application chrome.
  Advanced local CSS has a separate, explicitly acknowledged trusted setting.
  Neither style path changes Markdown, and unstyled HTML remains unstyled.
- Hybrid mode now derives inline HTML pairs and complete block HTML from the
  Markdown syntax tree. Only a conservative tag and attribute subset is shown as
  sanitized, keyboard-activatable previews. Scripts, frames, event handlers,
  style and media sources stay visible as editable source. Activating a preview
  restores its exact Markdown range without rewriting the document.

## Current evidence

- On 2026-09-18 the complete `pnpm check` gate passed: formatting, ESLint,
  139 unit tests across 27 files, and the production build.
- Unit coverage verifies styled/unstyled shell behavior, title escaping, CSP
  differences, shared body preservation, Unicode export naming and persisted PNG
  scale validation. It also verifies page-break insertion, default-off automatic
  pagination, print-template persistence, page-counter expansion and CSS-safe
  title/template escaping.
- All 62 Chromium contract scenarios pass. Browser coverage exports both variants
  from the same extended Markdown source, checks semantic structures and
  sanitizer invariants, embeds an authorized local image, rejects a failed image
  read before writing, renders MathML and Mermaid into both variants, rejects
  invalid math or diagrams before writing, then prints without changing canonical
  editor state. The output benchmark additionally provides structural parity and
  three reviewed Windows visual snapshots. PNG coverage checks the 2x raster
  dimensions and signature, rejects remote images without changing source, and
  keeps a fourth reviewed Windows visual baseline for the complete benchmark.
  The same suite inserts and undoes a manual page break, then verifies Chromium's
  computed print styles for the marker, a later H1 and the footnote section. It
  also confirms Chromium accepts the nested margin-box rules and emits a PDF.
- A separate four-page A4 PDF visual check reviewed the first and last pages in
  Chromium's PDF viewer: the repeated header remained clear, numbering advanced
  from 1 / 4 to 4 / 4, and body content did not overlap either margin box.
- Two browser contracts cover the optional DOCX boundary: successful export receives
  only offline sanitized HTML, while remote-image input fails before the native
  command; a missing binary exposes the official installation URL without export.
- The spellcheck browser contract proves dictionaries are absent before opt-in,
  verifies US/UK switching and persistence, excludes Markdown code and link
  destinations, and applies a suggested correction to canonical source.
- CSS parser, persistence and browser contracts cover theme replacement, document
  scope, opt-in advanced CSS and styled/unstyled export behavior. HTML preview
  tests cover inline and block fragments, unsafe markup staying as source,
  keyboard expansion, non-interactive preview descendants, exact source
  preservation and sanitized export parity.
- The isolated 1/10 MiB Chromium editor benchmark reports no budget breaches;
  the latest 10 MiB dispatch-to-paint P95 is 335.8 ms against the 500 ms limit.
  A cold Vite harness load once exceeded Playwright's 30-second navigation
  default before measurements began; the harness now allows 90 seconds for
  startup without changing measured performance budgets.
- A 360 px forced-colors Chromium smoke check now verifies that the document
  editor, settings and export panels stay within the viewport and that the
  export controls remain reachable by keyboard. The title bar wraps its actions
  at narrow widths instead of overflowing the window.
- The writing layout now opens in hybrid mode with wrapping enabled, including
  a one-time upgrade from the earlier no-wrap settings default. Its reading
  column is centered at 820 px; common formatting remains in one short toolbar
  while other commands and table controls live in an accessible disclosure.
  Chromium checks at 1100, 800 and 360 px verify no horizontal scrolling in the
  page, title bar, toolbar or editor, including a 500-character unbroken line.
  The 360 px status bar reduces to encoding, line endings and word count.
- An automated axe scan now covers the main workspace, settings, export, hybrid
  previews, outline/search panels and dark theme. It exposed an invalid tablist
  child, a missing page heading and an unreachable scroll region; the tab close
  controls now sit outside tablist semantics, the app brand is a heading and the
  editor scroll region has a named keyboard focus stop.
- The rebuilt Windows Tauri WebDriver application passes five real-WebView
  scenarios plus the two-process restart recovery check. A layout scenario
  checks the actual window, title bar, toolbar and editor for horizontal
  overflow after entering a 500-character line; both its default and wrapped
  screenshots in `test-results/native/run-bMmL0M` were visually reviewed. The
  workspace scenario opens a real authorized folder through a test-only picker
  input. It runs axe against its file tree, creation and management forms, quick
  open, document and
  global search. It exposed low-contrast search labels/inputs and invalid quick
  open listbox semantics; both have been corrected. The folder still passes the
  normal Rust canonicalization and authorization checks. The continuous editing
  scenario also inserts `[toc]` from the native toolbar, undoes and redoes it,
  then confirms the exact source survives recovery.
- The production configuration builds unsigned Windows x64 NSIS installers in
  both debug and release modes. The release-mode output is
  `apps/desktop/src-tauri/target/release/bundle/nsis/MDEditor_0.1.0_x64-setup.exe`.
  Its executable reports product/version `MDEditor`/`0.1.0`, company
  `MDEditor contributors`, and includes the configured application icon. The
  installer reports version `0.1.0`. The current local build has not been
  installed or tied to a clean release commit.
- The non-WebDriver Windows manual harness now prepares a combined M4/M6 result
  template. Its verifier requires recorded contrast theme, display resolution,
  physical keyboard use, native minimum window size, scaling of at least 150%,
  and checked keyboard/contrast/scaling/source-preservation results. Preparation
  succeeded in an isolated run; no human display result has been claimed. A
  2026-09-17 launch created `run-bLvYLG`, but Windows Computer Use did not list
  its running window, so no display inputs or decisions were recorded. The
  evidence verifier correctly rejects this incomplete run. Its explicit-path
  CLI now accepts the documented `--` separator and rejects artifacts whose
  resolved paths escape the isolated run through a directory link.
- A later direct window-tool launch completed native Open, Save As, HTML export
  and Microsoft Print to PDF in isolated fixture paths (`run-Si7gvX`). Its
  one-page A4 PDF and HTML files were checked for existence and hashes. This
  launch did not use the scripted runner's data-profile overrides or record an
  application exit code; the Windows contrast, scaling and physical-keyboard
  checks remain untested. The evidence verifier still rejects this partial run.
- The latest 2026-09-18 non-WebDriver manual binary has SHA-256
  `630ea618e079c721e4929917627a9e00df1cb66df14b201c324084b0d8e211f9`.
  The new `run-QYPPen` fixture records this exact binary and its initial file
  hash. It is preparation only (`appExitCode: null`); system IME, native dialogs,
  physical keyboard, contrast and display scaling are still unverified.
- The less crowded file-menu layout passes 62/62 Chromium end-to-end scenarios
  and 6/6 Windows WebView2 native scenarios. Reviewed screenshots at 1100 and
  360 CSS pixels show no page overflow; the 360-pixel file menu fits in the
  viewport. These layout checks do not replace the physical display gate.
- A later native resize check at 125% Windows scaling produced a 346 CSS-pixel
  WebView content width. After the editor reflowed, the page, titlebar, toolbar
  and editor each had scroll width equal to client width, including a
  500-character unbroken line; the file menu stayed inside the window. Evidence
  is in `test-results/native/run-5pMMrZ/layout-narrow-measurements.json` and
  its narrow screenshots. This is an automated WebView check at 125% scaling,
  not the still-open physical >=150% scaling and contrast-theme gate.
- On 2026-09-18 the Windows Computer Use connection still failed before it could
  list a window (`native pipe is unavailable`, OS error 2). The existing native
  layout screenshots and WebView scroll assertions remain the available evidence;
  they do not complete the system display checks.
- Windows Rust formatting, Clippy and all 35 native tests pass, including the
  independent PNG/DOCX signatures, bounds and atomic-write contracts.
- A fresh 2026-09-18 worktree check passed formatting, lint, 139 unit tests,
  production build and all 62 Chromium end-to-end scenarios. Windows Rust
  formatting, Clippy with warnings denied and all 35 tests also passed.
- The isolated 10 MiB editor benchmark measured 525.1 ms dispatch-to-paint P95
  on its first run, above the 500 ms budget; a direct rerun on the same worktree
  measured 478.0 ms with no budget breach. Both results are retained as local
  performance evidence. The release gate still needs a stable run from the
  eventual clean commit; the budget has not been changed.
- A [0.1.0 release-notes draft](RELEASE_NOTES_0.1.0_DRAFT.md) now captures the
  implemented scope, supported package and known limits. Its commit, installer
  checksum, installed-package smoke test, system-input/display result and CI
  fields remain pending.

## Former remaining M6 work — disposition on 2026-09-28

- The remaining Windows input/display and formal installed-package acceptance work is retired by the maintainer, without a claim that it passed. The [display checklist](M6_WINDOWS_DISPLAY_ACCEPTANCE.md) remains available for optional targeted diagnosis.
- A clean-commit installer, checksum, release notes and public 0.1.0 release are complete. Future releases follow the current [distribution workflow](MANUAL_DISTRIBUTION.md).
