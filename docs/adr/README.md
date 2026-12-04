# Architecture Decision Records

ADRs record decisions that are expensive or risky to reverse. Use the next four-digit sequence, copy `template.md`, and open the decision for review before depending on it broadly.

Statuses are `Proposed`, `Accepted`, `Superseded` or `Deprecated`. Never rewrite the decision history to hide a change; add a superseding ADR and link both records.

Current decisions include [0008: Explicitly authorized folder workspace](0008-authorized-folder-workspace.md), which defines the M5 filesystem authority boundary.

[0012: Preview cell editing and structured clipboard](0012-preview-cell-editing-and-clipboard.md)
records how transient cell inputs and rich paste continue to use canonical Markdown transactions.

[0013: Local export configuration presets](0013-export-presets.md)
records bounded personal configurations and the separate export controls component.

[0014: Compact native byte transport](0014-compact-native-byte-transport.md)
records strict Base64 IPC while preserving document bytes and existing file authority.

[0015: Portable image dimensions and alignment](0015-image-dimensions-and-alignment.md)
records image layout as local HTML edits and preserves workspace reference operations.

[0016: Synchronize open-document links](0016-synchronize-open-document-links.md)
records fingerprint-approved local updates during same-directory rename, retaining undo and dirty-document protection.

[0017: Synchronize workspace document moves](0017-synchronize-workspace-document-moves.md)
records local link edits, path-only updates and exact-file capability relocation for saved open tabs.

[0018: Synchronize workspace image operations](0018-synchronize-workspace-image-operations.md)
records approved local edits for image move/copy/consolidation, complete write previews and exclusive relocation.

[0019: Print pagination and resource readiness](0019-print-pagination-and-resource-readiness.md)
records continuous print layout, Chinese text mapping checks and bounded preparation of fonts and images.

[0020: DOCX references and bounded Pandoc conversion](0020-docx-references-and-bounded-conversion.md)
records app-owned reference copies, validated packages, persistent selection and bounded conversion with incomplete-output errors.

[0021: Writing toolbar and selection semantics](0021-writing-toolbar-and-selection.md)
records grouped formatting controls, bounded selection-derived feedback, structural Markdown preservation and application shortcuts inside table cells.

[0022: Link editing and sized table insertion](0022-link-editing-and-table-insertion.md)
records shared-reference preservation, address validation, modal selection/focus restoration and size-controlled table insertion after intact blocks.

[0023: Partial text style transactions and current-image entry](0023-partial-text-style-transactions.md)
records uniform partial/mixed style changes, local syntax-preserving rewrites, CRLF selection mapping, isolated undo and current-image toolbar behavior.

[0024: Caret typing styles, partial inline code and math protection](0024-caret-typing-styles-and-inline-code.md)
records ephemeral typing intent, atomic input formatting, composition deferral, partial code semantics, profile-aware math protection and cell input synchronization.

[0025: Paragraph breaks and block navigation](0025-paragraph-breaks-and-block-navigation.md)
records hybrid paragraph semantics, balanced style/link/heading splits, table boundary writing, native cell keys and source-preserving navigation.

[0026: Retained selection fragments](0026-retained-selection-fragments.md)
records balanced Enter/deletion endpoints, complete middle-block removal, list/task continuation, heading joins, mapped carets and isolated undo.

[0027: Selection input and clipboard](0027-selection-input-and-clipboard.md)
records literal single-line selection input, retained link targets, independent Markdown paste, balanced cut and prose-to-code conversion.

[0028: Multiline literal selection input](0028-multiline-selection-input.md)
records paragraph continuation, per-line styles and link targets, container prefixes, empty lines, multiple cursors and a single replacement undo.

[0029: Literal syntax preview](0029-literal-syntax-preview.md)
records reversible escape/title hiding, local activation, source line boundaries and code/math guards.

[0030: Multiline literal input at carets](0030-multiline-caret-input.md)
records caret-only paragraph continuation, retained code/link bodies, stable reference identities, outer link boundaries and fixture initialization.

[0031: Retained selection line breaks](0031-retained-selection-line-breaks.md)
records balanced cross-block Shift+Enter, same-item container continuation, semantic parked positions and composed mixed-lane history.

[0032: Semantic selection clipboard fragments](0032-semantic-selection-clipboard.md)
records partial rich copying, retained style/link/structure context, shared exact-source copy/cut payloads and HTML title/alignment import.

[0033: Collapsed prose block joins](0033-collapsed-prose-block-joins.md)
records visible-caret deletion, retained styles/links/headings/tasks, raw-block navigation and composed mixed-lane undo.

[0034: Retained structural selection endpoints](0034-structural-selection-endpoints.md)
records top-level code/math/table endpoint fragments, cell transport, safe code fences, retained link suffixes and composed undo.

[0035: Selection editing within a GFM table](0035-table-internal-selection.md)
records cell-wise linear selections, retained table skeletons and link identity, multiline code transport, typing intent and composed undo.

[0036: Mixed table and prose selections](0036-mixed-table-and-prose-editing.md)
records independent mixed ranges, inactive text positions, per-lane multiline semantics, code fence completion and composed undo.

[0037: Literal block body selections](0037-literal-block-selection-editing.md)
records fenced-code and recognized multiline math body selections, balanced mixed lanes, deletion-created fence protection and retained literal typing intent.

[0038: Nested prose container editing](0038-nested-prose-container-editing.md)
records parsed container prefixes, balanced nested Enter/Shift+Enter and multiline input, contiguous sibling numbering and composed cursor/history mapping.

[0039: Container block paste and Source clipboard policy](0039-container-block-paste.md)
records parsed block continuation, balanced caret/selection paste, retained item/heading metadata, post-block prose carets and mode-specific clipboard payloads.

[0040: Nested table transport and container presentation](0040-nested-tables-and-container-presentation.md)
records parsed table body offsets and prefixes, container-local adjacency, per-level quote guides and reversible gutter presentation.

[0041: Nested literal body editing](0041-nested-literal-body-editing.md)
records nearest literal body recognition, parsed multiline transport, nested line breaks, fence growth and independent history.

[0042: Nested formula and diagram previews](0042-nested-formula-and-diagram-previews.md)
records local prefix projection and source offsets, complete complex bodies, shared math protection and explicit preview activation positions.

[0043: Nested structural selection endpoints](0043-nested-structural-selection-endpoints.md)
records nearest raw/prose endpoints, retained container/table transport, task-first formula boundaries and independent mixed-range break rules.

[0044: Cross-container structural boundaries](0044-cross-container-structural-boundaries.md)
records shared ancestor boundaries, restored right branch metadata, task container shells, Setext underline transport and literal-aware paste context.

[0045: Parsed toolbar format feedback](0045-parsed-toolbar-format-feedback.md)
records syntax-derived nested heading/list state, nearest task identity and bounded feedback; functional runtime acceptance is complete.

[0046: Multipart dollar math editing](0046-multipart-dollar-math-editing.md)
records whole literal formula bodies, container/task identity and bounded incremental closing-line recognition with completed runtime acceptance.

[0047: Nested collapsed prose joins](0047-nested-collapsed-prose-joins.md)
records parsed container gaps, adopted right descendants, shared-middle heading/caret mapping, raw-body navigation and bounded native-focus synchronization with completed runtime acceptance.

[0048: Indented code body editing](0048-indented-code-body-editing.md)
records structural code prefixes, empty-row grammar probes, nested endpoints and retained input/undo with completed runtime acceptance.

[0049: Toolbar command availability](0049-toolbar-command-availability.md)
records disabled disclosure behavior, roving focus and parsed table action eligibility with completed runtime acceptance.

[0050: Toolbar focus and selection input](0050-toolbar-focus-and-selection-input.md)
records responsive control identity, staged menu Escape, retained writing selections,
visible whitespace and inherited styles from the advanced parse tree with completed runtime acceptance.

[0051: Inline selection input boundaries](0051-inline-selection-input-boundaries.md)
records per-selection placement at inline boundaries and retained partial link/code
contexts, plus unchanged native range synchronization, with completed runtime acceptance.

[0052: Selection deletion and history](0052-selection-deletion-and-history.md)
records selected Backspace/Delete continuation, exact redo carets and reversible
typing styles across modes, empty-prose input reset and unchanged nonempty native
range synchronization, with completed runtime acceptance.

[0053: Single-line math editing](0053-single-line-math-editing.md)
records literal formula promotion, container-preserving scaffolding, body caret
mapping and dispatch-time history selection records, with completed runtime acceptance.

[0054: Editor preferences reconfiguration](0054-editor-preferences-reconfiguration.md)
records per-editor preference snapshots, stable dictionary callbacks and fixed
binary native performance comparisons, with completed runtime acceptance.

[0055: Toolbar menu focus dismissal](0055-toolbar-menu-focus-dismissal.md)
records disclosure closure when focus leaves, independent nested-menu handling
and the boundary between real browser Tab navigation and synthetic native keys.

[0056: Toolbar discovery and visual hierarchy](0056-toolbar-discovery-and-visual-hierarchy.md)
records the current screenshot audit, lighter format controls, non-wrapping fixed
disclosures, and shared Chinese/heading/shortcut command discovery.

[0057: Visible edit history](0057-visible-edit-history.md)
records active-document history availability, responsive undo/redo controls,
command discovery and source/preview-cell focus restoration.

[0058: Clear text styles and consistent redo shortcuts](0058-clear-text-styles.md)
records combined local style removal, retained structures and literal code text,
mixed-selection history, and explicit handling of the advertised redo chord.

[0059: Diagram template insertion](0059-diagram-template-insertion.md)
records discoverable Mermaid templates, cancellable live previews, preserved
source/container ownership, editable labels and isolated insertion history.

[0060: Footnote writing operations](0060-footnote-writing-operations.md)
records automatic source identifiers, shared/local definitions, scoped container
indexing, paragraph continuation and active-cell range preservation.

[0061: Footnote source navigation](0061-footnote-source-navigation.md)
records shared source indexing, mapped occurrence-specific return points,
read-only navigation, accessible preview actions and current-cell restoration.

[0062: Native Word footnotes](0062-native-word-footnotes.md)
records DOCX-only semantic annotations, native note bodies and bounded repair of
missing part-local image relationships before package validation and atomic save.

[0063: Footnote output order and authoring labels](0063-footnote-output-order-and-authoring-labels.md)
records first-reference numbering, reachable-note rendering, visible source
identifiers and compact hybrid note layout without an input-time document scan.

[0064: Bounded edit notifications](0064-bounded-edit-notifications.md)
records immediate revision/newline metadata, compatible opt-in text snapshots and
native application input diagnostics with canonical-source restoration checks.

[0065: Native PDF export with heading bookmarks](0065-native-pdf-bookmarks.md)
records the direct save action, isolated bounded WebView2 rendering, active-HTML
rejection, native bookmark/layout evidence and atomic destination protection.

[0066: Portable Mermaid labels as native SVG text](0066-portable-mermaid-svg-labels.md)
records the shared root label policy, protected source overrides, actual DOCX
media checks and scoped read-only Word page evidence.

[0067: Portable diagram colors and export layout](0067-portable-diagram-colors-and-export-layout.md)
records CSS color serialization, stable export measurement, complete Gantt dates
and bounded layout adjustment without changing canonical Markdown.

[0068: Preserve authored DOCX titles](0068-authored-docx-titles.md)
keeps synthetic filename labels out of Word's body while retaining all authored
headings, public HTML identity and export filenames.

[0069: List level editing](0069-list-level-editing.md)
records prefix-only list subtree movement, keyboard/toolbar/palette availability,
selection mapping and independent history while preserving literal key paths.

[0070: Explicit clipboard copy operations](0070-explicit-clipboard-copy.md)
records Markdown / HTML Code commands, semantic selection serialization, source
fidelity and failure handling. Runtime acceptance remains in progress; native
OS clipboard content matching is not yet verified.

[0071: Default plain-text clipboard preference](0071-default-copy-preference.md)
records persisted ordinary-copy behavior, rich HTML independence, table cell and
rectangle handling, source/history preservation and bounded settings wrapping.
System clipboard interoperability remains a separately unverified acceptance item.

[0072: Preserve soft line breaks in reading and output](0072-soft-line-break-rendering-preference.md)
records the optional shared rendering policy, persistent settings, source/history
preservation and validation across preview, HTML, PNG, printing, PDF and DOCX.
Accepted after 2645 unit, 943 browser and 101 native tests passed. Prior clipboard
failures are retained historically; current plain-text fixture matches passed.

[0073: Preserve consecutive spaces in reading and output](0073-consecutive-space-rendering-preference.md)
records independent opt-in prose whitespace, cross-inline preservation, source/history
fidelity, literal code CSS and bundled text-only Pandoc code restoration. Feature
checks, 2656 unit, 962 browser, Rust gates and three actual Pandoc tests passed.
Full native acceptance remains 100/102: two clipboard matches failed while a
no-content Windows probe returned access denied. Overall Typora work remains active.

[0074: Explicit hard line break from the writing toolbar](0074-explicit-hard-line-break.md)
records discoverable insertion, standard local Markdown transactions, typing-style
continuation, independent history and heading anchor compatibility. Feature output,
2725 unit and 990 browser checks passed. Full native acceptance is 101/103; OS clipboard text matching remains incomplete.
Overall Typora work remains active.

[0075: Authored document information and optional covers](0075-document-information-and-cover.md)
records local YAML edits, bounded opaque editor syntax, discoverable metadata entry,
shared properties and opt-in cover pages. 2803 unit, 1008 browser and actual output
checks passed. Full native acceptance is 102/104; two OS clipboard text matches remain incomplete.
Overall Typora work remains active.

[0076: Page-bounded export figures](0076-page-bounded-export-figures.md)
records print-only figure sizing and bounded DOCX body-image adaptation while retaining
canonical source and original media. 2807 unit, 1012 browser and actual page-completeness
checks passed. Full native 103/105; two OS clipboard matches remain incomplete.
Word PDF cross-check and whole-document header/footer appearance remain unverified.
Dense landscape labels and multi-page continuation remain open; overall Typora work stays active.

[0077: Readable flowchart continuation](0077-readable-flowchart-continuation.md)
records the opt-in vector continuation, print remainder probe, separate DOCX template geometry and open pagination/viewer acceptance.

[0078: Padding-aware split preview scroll boundaries](0078-padding-aware-split-scroll.md)
records transient edges, measured viewport refinement, synchronous realized targets,
input priority and layout-commit restoration. 2820 unit and 1029 browser checks
pass; full native 106/108, with two OS clipboard matches still failing.
Overall Typora work remains active.

[0079: Bounded recovery snapshots and raw transport](0079-raw-recovery-transport.md)
records one pending recovery write, canonical capture at the queue head, raw-byte
IPC and unchanged on-disk format. The final two native 10 MiB runs reach revision
400; both original runs fail latest recovery. 2820 unit and 1032 browser checks
pass. Input tails remain unaccepted and overall Typora work stays active.

[0080: Reuse immutable document statistics](0080-document-statistics-reuse.md)
records sequential scans, weak numeric totals, valid mode-change completion and
selection-only reuse. 2832 unit, 1033 browser and 745 Unicode comparisons pass.
All four native runs retain exact source/disk and latest revision-400 recovery;
their timings do not establish improved input tails. Overall work remains active.

[0081: Rejected native recovery worker and frame-yield experiments](0081-native-recovery-worker.md)
records shorter local recovery tasks but higher hybrid input P95, a separate
unsuccessful statistics yield trial, and exact restoration of stage 0080.
Eight ABBA runs retain source/disk/latest recovery; no new runtime changes are
accepted. Foreground observability and overall Typora work remain open.

[0082: Derive nested preview activation from the ensured parse tree](0082-ensured-preview-activation.md)
records a deterministic stale-tree body-offset failure and one product expression
fix. 2846 unit, 14 focused browser, 20 Home repetitions and the final 1047 browser
report pass. The first full-run iframe-readiness failure is retained with the
test's visible-content wait; original thresholds and source assertions remain.
34 archived artifacts and fixed source/build fingerprints verify; the expired
final browser shell code stays unknown. Broader Typora acceptance remains open.

[0083: Focus writing-dialog inputs and identify invalid fields](0083-writing-dialog-field-focus.md)
records table input entry and recovery, precise link validation, ten controlled
before failures, 2846 unit / 12 focused / 1059 full browser passes and eight
current Chrome screenshots. An isolated default-feature Release builds without
WebDriver or an installer; native capture/activation remain unaccepted. Thirty-six
artifacts verify. Prioritize common overflow actions next; broader work continues.

[0090: Current-table dimensions and local structural transactions](0090-table-resize.md)
records three size entries, content-removal preview, immutable target validation,
selection restoration, one undo, implicit-cell focus and disabled boundary actions.
2930 units, 43 focused and 1154 full browser cases plus an isolated default-feature
Release pass; native and physical input acceptance remain open.

[0091: Code-fence language and info editing](0091-code-fence-language.md)
records three entries, metadata-preserving language choices, immutable targets,
local info changes and necessary tilde separation. Forty core cases include four
candidate failures with the same final test hash;2970 units,64 focused and1175 full
browser cases plus an isolated default-feature Release pass. Native and physical
input acceptance and broader Typora work remain open.

[0093: Shared code languages and bounded presentation](0093-shared-code-highlighting.md)
records common grammars, aliases and inert token spans across editing and HTML,
outer Markdown editing boundaries, bounded fallback and paper/dark contrast.
3070 units,79 focused and1276 full browser cases plus an isolated default-feature
Release pass; physical input and broader Typora/output acceptance remain open.

[0094: Reuse safe whole-document clipboard rendering](0094-reuse-safe-whole-document-copy.md)
records the complete-selection exception to final fragment sanitization, with the shared safe renderer as its boundary. Partial fragments retain their final sanitizer. Same-test old controls, 52 focused / 3196 unit / 1327 full browser cases, default Release and consecutive copy observations pass; larger copy cost and broader Typora acceptance remain open.

[0095: Rejected render-scoped block-start windows](0095-render-scoped-block-start-windows.md)
records the slower exact-suffix cache and its rollback.

[0096: Literal candidates before block-start grammar](0096-literal-block-start-candidates.md)
records stateless hint search, unchanged grammar and full copy acceptance; larger-input and physical acceptance remain open.

[0097: Editable command search navigation](0097-editable-command-search-navigation.md)
keeps query focus while selecting commands, exposes active options and preserves IME guards; source/history and complete runtime gates verified.

[0098: Explain unavailable commands](0098-explain-unavailable-commands.md)
adds actionable palette reasons and accessible descriptions while retaining original availability and execution predicates.

[0099: Preserve command selection through state updates](0099-preserve-command-selection-through-state-updates.md)
keeps a selected command identity across availability updates and requires deliberate reselection when it becomes unavailable.

[0100: Reuse sanitized renderer DOM](0100-reuse-sanitized-renderer-dom.md)
removes a full-output reparse while keeping sanitizer policy, postprocessing and rich clipboard results unchanged.

[0101: Purified fragment experiment — rejected](0101-consume-purified-dom-fragment.md)
records compatible output but insufficient measured benefit; accepted stage108 was restored exactly.

[0102: Combine enabled block-start hints](0102-combine-enabled-block-start-hints.md)
shares the earliest advisory boundary while retaining each block tokenizer and renderer.

[0103: Document search keyboard workflow](0103-document-search-keyboard.md)
supports repeatable field focus, direct replacement, Enter and panel-wide Escape.

[0104: Canonical save points](0104-canonical-save-points.md)
recognizes saved source after undo while preserving monotonic asynchronous-save revisions.

[0105: Plain word continuations](0105-plain-word-continuations.md)
delegates the existing GFM Autolink rule and batches ordinary text without changing the dialect.

[0106: Complete KaTeX preview DOM](0106-batch-katex-preview-dom.md)
uses the public string renderer and a browser fragment while preserving complete MathML and exceptional generated characters.

[0107: Discoverable writing shortcuts](0107-writing-format-shortcuts.md)
routes platform-aware writing chords through existing controls and searches complete shortcut queries by their exact chord.

[0108: Platform strike shortcuts](0108-platform-strike-shortcuts.md)
adds strike accelerators and distinguishes literal Control from Command in macOS complete chord queries.

[0109: List shortcuts and app bindings](0109-list-shortcuts-and-app-bindings.md)
shares application-binding precedence across list routing, toolbar hints and complete command queries.

[0110: Writing-view access](0110-writing-view-access.md)
shares F8/F9, state-aware commands and menu hints while returning to the original editing selection.

[0111: Insertion shortcuts and source-mode default](0111-insertion-shortcuts-and-source-mode.md)
adds table/math shortcuts while preserving saved application bindings and selection/history.

[0112: Semantic underline formatting](0112-semantic-underline-formatting.md)
shares selection, typing, clear-style and clipboard behavior with safe HTML output.

[0113: Certified plain-paragraph reuse](0113-certified-plain-paragraph-reuse.md)
reuses completed plain paragraph trees with unchanged block starts and guarded incremental edits.

[0114: Line-scanned Setext headings](0114-line-scanned-setext-headings.md)
preserves installed heading grammar and complete long multiline text without per-character body-regexp stack growth.

[0115: Bounded HTML text nodes](0115-bounded-html-text-nodes.md)
preserves complete long-text wrapping and visible tails with comment-separated derived HTML text nodes.

[0116: Measured source scroll ranges](0116-measured-source-scroll-ranges.md)
restores current source geometry after mode changes and maps multiline preview blocks using measured source range fractions.

[0117: Explicit task status commands](0117-explicit-task-status.md)
changes parsed task checkbox status through menus and search while preserving source, unselected parents and independent undo.
