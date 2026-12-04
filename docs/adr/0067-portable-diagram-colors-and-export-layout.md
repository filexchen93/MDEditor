# ADR 0067: Portable diagram colors and export layout

Date: 2026-10-17

Status: Accepted

Related: [0006](0006-preview-security-model.md),
[0019](0019-print-pagination-and-resource-readiness.md),
[0066](0066-portable-mermaid-svg-labels.md)

## Context

Word 16.0.19127 rendered the public pie template's HSL paint attributes as gray,
while equivalent RGB legend styles retained their colors. A read-only browser
probe confirmed matching sRGB colors in the same SVG. Actual application exports
with equivalent RGB/RGBA attributes restored both the public palette and a custom
transparent green sector in Word.

The locked Mermaid Gantt renderer takes its width from its temporary SVG's parent
element unless the source explicitly supplies `gantt.useWidth`. Exported geometry
therefore depended on the application window. The baseline Word Gantt image was
420 pt wide for a 1085-unit viewBox, making its 10-unit date labels approximately
3.87 pt. Widening the editor made the eventual Word labels smaller.

## Decision

- Keep SVG vector graphics and native SVG labels. Normalize recognized HSL paint
  attributes through the browser's CSS color parser to equivalent RGB/RGBA values.
  Preserve alpha and paint specificity. Hex colors, references and source labels
  retain their meaning. The CSS Color specification describes
  [sRGB serialization](https://www.w3.org/TR/css-color-4/#serializing-sRGB-values).
- Canonicalize safe generated SVG stylesheets through CSSOM so their color
  declarations use the same notation. Preserve rule order and specificity; retain
  the existing resource checks before parsing and after serialization. Platforms
  without constructable stylesheets keep their original safe stylesheet.
- Resolve exported diagrams in a temporary 600 px measurement container,
  independent of the application window. Source-supplied diagram sizing remains
  authoritative. The host is offscreen, inert and hidden from accessibility APIs,
  and is removed in `finally` on success or failure.
- For exported Gantt diagrams, use date labels of at least 14 SVG units and choose
  their angle from measured text and tick spacing. Preserve complete dates rather
  than abbreviating the year or removing ticks. Extend the viewBox to include the
  transformed label bounds. Measure date text only: an out-of-range today marker
  is intentionally clipped and must not expand the exported canvas.
- Bound layout adjustment to ordinary diagram widths and axis sizes. Preserve
  explicitly wide/dense source diagrams instead of iterating unbounded geometry.
  This policy improves the default layout; it does not guarantee legibility for
  arbitrary user-selected dimensions or narrow reference-document columns.
- Keep authoring-preview geometry, canonical Markdown, editing transactions and
  undo history unchanged. Exported HTML, images, PDF and DOCX share the same SVG
  resolver. Preserve native Word math and the existing footnote/image pipeline.

## Verification

Verify actual export bytes for default colors and custom alpha, literal source,
safe fragment references, complete date labels, non-overlapping text, viewBox
bounds and identical geometry at 1280/320 window widths. Keep the existing PNG,
styled HTML and print-media benchmark thresholds and snapshots.

Use actual application/Pandoc DOCX exports, then inspect native Word page images
and record the image width in points. Include all six public templates, a custom
color/transparency chart, visible note images, native equations and the unchanged
310-marker long corpus. Keep failed baselines and intermediate calibrations.
The implementation record and evidence index carry final gate results and hashes.

Word title handling, figure pagination, later-page header/footer capture,
cross-viewer compatibility and load stability remain separate open work. Do not
interpret this decision as completing all Word layout or overall Typora parity.
