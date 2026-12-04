# 0075: Authored document information and optional covers

Status: Proposed (2026-10-19; feature/output verified, full native gate incomplete)

## Context

The fresh five-step baseline has no document-information command. YAML title,
author and date remain a visible source block in reading and actual HTML output;
the downloaded HTML still uses the file name and has no author metadata.
Typora's [YAML guide](https://support.typora.io/YAML/) uses authored fields for
metadata and its [export guide](https://support.typora.io/Export/) describes a
separate optional cover. The previous authored-Word-title decision prevents a
file name from silently becoming a visible Word title.

## Decision

Add a document-information form using the existing writing-insertion dialog,
toolbar grouping, command search, focus restoration and one-transaction history.
Expose title, subtitle, author(s), date and optional descriptive fields. Read
these from canonical YAML front matter; apply only changed known values as local
source edits. Preserve the body, unknown keys, comments, newline policy and undo.
Use the existing cached YAML parser as a declared direct dependency; inspect
bounded AST nodes without expanding aliases or accepting executable tags.

Treat a closed root header as an opaque Markdown syntax block in the editor and
outline, using the same BOM-aware physical-line boundary as rendering and local
edits. YAML text must not start Markdown headings, fences or TOC entries. Reparse
the bounded header when a closing delimiter is completed, retaining configured
code-language, math and footnote parsers. Derive preview offsets in CodeMirror's
internal LF coordinates while retaining the document's saved newline policy.

Valid document metadata is derived into reading/export properties; source and
hybrid editing retain a reversible authoring representation. Invalid or unsupported
headers remain recoverable source, with actionable form errors. Empty, duplicate,
multiline, quoted, Unicode and profile-disabled cases need explicit coverage.

An authored `mdeditor-cover: true` opts the document into a visible information
block in reading/HTML/PNG and a separate cover page in PDF/print/Word. Absence is
false. Never synthesize a visible title from a file name. Keep authored H1s, the
ordinary body, template styles and existing output resources. Export metadata is
text only; YAML does not gain arbitrary script, CSS, command or path authority.

Actual HTML, PNG, PDF metadata/bookmarks and DOCX properties/pages must be checked,
including cover off/on, both default/reference Word styles and body-only files.
Use shared derived fields and preserve the prior no-synthetic-Word-title behavior.

## Validation

Capture and inspect the complete five-step flow again, plus narrow/keyboard/error
states. Cover local edits, comments, other keys, unchanged apply, undo/redo,
selection/history, read-only/composition and stale-dialog guards. Run project,
complete browser and applicable native/Rust gates. Keep all prior evidence
immutable and report OS clipboard acceptance separately if access remains denied.

Final validation: 2803 unit, 18 focused browser, 3 export-contract and 1008 full browser tests passed; Rust formatting, Clippy with warnings denied, 89 default and 4 real Pandoc tests passed. The final focused native output test passed. Full native `run-4sNNkz` passed 102/104 in 12m 9.7s. Two OS clipboard text matches remain incomplete; the post-run no-content probe returned access denied (5), with no permissions changed. All 22 focused/full PDF and Word pages were opened and inspected. The fixed inventory covers 256 source/test/config inputs and 163 build files. Four prior benchmark PNGs remain byte-identical; three separately named metadata-output baselines were visually reviewed without relaxing tolerances.

See the [flow audit](../DOCUMENT_INFORMATION_USABILITY_AUDIT_2026-10-19.md) and [evidence](../assets/document-information/README.md). Overall Typora work remains active.
