# ADR 0066: Portable Mermaid labels as native SVG text

Date: 2026-10-17

Status: Accepted

Related: [0006](0006-preview-security-model.md),
[0062](0062-native-word-footnotes.md)

## Context

Actual Microsoft Word 16.0.19127 page images of the application's DOCX exports
showed flowchart boxes and arrows without the Chinese labels “开始” and “完成”.
The embedded SVG retained those labels inside `foreignObject` HTML, with no
equivalent SVG text. Checking only the existence of the media part did not detect
this visible loss.

The locked Mermaid 11.17.1 configuration has a root `htmlLabels` setting. Mermaid
[documents that this root setting takes precedence](https://mermaid.js.org/config/schema-docs/config-properties-htmllabels.html)
over the deprecated diagram-specific setting. The application's previous
`flowchart.htmlLabels: false` therefore did not enforce portable labels.

## Decision

- Set root `htmlLabels: false` in the shared Mermaid initializer. Keep vector
  diagrams and native SVG text in the editor, reading view and export resolver.
  Do not rasterize diagrams or add a separate DOCX renderer configuration.
- Add `htmlLabels` to Mermaid's protected configuration keys, preserving the
  library's existing default `secure` keys. Document init directives and front
  matter cannot replace portable labels with HTML. Legacy flowchart overrides
  remain subordinate to the root setting. This is an intentional display policy;
  the source directives themselves remain unchanged.
- Retain existing strict Mermaid security, limits and SVG sanitization. Canonical
  Markdown, editing transactions, undo history and native Word equations remain
  unchanged.
- Verify real export bytes rather than a mocked renderer: plain flowcharts,
  root init/front matter overrides, legacy overrides and rich multiline labels
  must contain SVG text and no `foreignObject`. Preserve exact Markdown.
- Exercise actual Pandoc DOCX exports with both default and reference styles.
  Check the SVG media text in addition to existing package, image, formula,
  footnote and failure-preservation assertions. A separate corpus uses all six
  public diagram templates, visible PNGs in body/notes and the unchanged shared
  310-marker long document.

## Visual verification and limits

Inspect every page produced by Microsoft Word's native
[`Page.EnhMetaFileBits`](https://learn.microsoft.com/en-us/office/vba/api/word.page.enhmetafilebits)
API, rasterized through Windows GDI+ at 120 dpi. Open only the application's test
exports read-only, disable macros, save no changes and quit only the newly owned
Word instance. Verify input hashes before and after. Archive the renderer script,
page images, package checks and exact build fingerprints with the implementation
record.

The available environment has Word, but no bundled LibreOffice/document dependency
loader. It cannot execute the document skill's `render_docx.py` workflow. Word's
PDF export method also stalled on an unchanged reference control; those probes
were cancelled and are not counted as passing. Native Word page evidence is
scoped to the tested build, not to LibreOffice, other Word versions or PDF export.

The native page images confirm restored labels and visible note images/formulas.
They also expose remaining quality work: very small Gantt labels, whitespace
before a large diagram and incomplete later-page header/footer capture reproduced
with the unchanged reference itself. Do not infer a template regression or close
all Word layout work from these images. Overall Typora parity remains active.
