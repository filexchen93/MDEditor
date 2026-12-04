# 0076: Page-bounded export figures

Status: Proposed (2026-10-19; implemented; page completeness checked; broader acceptance remains open)

## Context

A fresh twelve-step Chinese flowchart produces five PDF pages: the chart spans
three pages, with connectors cut at page boundaries. Both default and landscape
reference DOCX output use an 873pt-tall inline drawing. Actual Word pages omit
the last nodes; the landscape drawing overlaps the reference footer. The source,
SVG and later body text still contain the omitted content, so package text checks
alone cannot prove visible completeness.

The [Typora export history](https://support.typora.io/What's-New-0.9.71/)
documents scaling oversized diagrams for PDF. Pandoc 3.12's
[DOCX image writer](https://github.com/jgm/pandoc/blob/3.12/src/Text/Pandoc/Writers/Docx/OpenXML.hs)
fits images to page width without page-height information. The new baseline uses
the current product build, a new isolated browser and a new actual native export.

## Decision

Keep canonical Markdown, SVG media, reading geometry, HTML screen layout and PNG
output unchanged. Adapt only paginated output. In styled HTML print CSS, derive
the image height limit from A4/Letter, orientation and margins. Reserve the figure's
vertical margins and avoid splitting a diagram container. Keep the aspect ratio;
do not crop, rasterize, remove nodes or add authored source settings.

After actual Pandoc conversion and existing note-image repair, inspect bounded,
namespace-aware `word/document.xml`, retaining the existing 512 MiB expanded-package
ceiling. Read section sizes and margins, including
inherited values. For omitted attributes, use the existing Windows Word implicit
Letter canvas: 612x792pt, 72pt top/bottom and 90pt left/right margins, verified in
the baseline. Explicit section attributes override these values. Leave 24pt for
the inline paragraph's spacing/descent. Invalid dimensions fail before replacing
the selected output.

For an oversized body drawing, scale its outer `wp:extent` and picture-transform
extents by one factor. Replace only numeric attribute values, preserving unknown
attributes, their quoting and all other XML bytes. Compact changes in one linear
pass without a second body-sized allocation. Raw-copy other ZIP parts, including original
SVGs, styles, properties, relationships, headers, footers and notes. If no image
needs adapting, return the original package bytes. Do not modify imported templates
or their stored copies. Add a concise export notice when images are reduced.

The export panel explains automatic scaling and recommends portrait paper for
long flows. DOCX continues to use its reference document, independently of PDF
print preferences. No new default switch or second persistent document state is
introduced.

## Verification and limits

Keep the twelve-node baseline source exact. Verify all nodes on one actual PDF
page, ordinary text and margins, source preservation and unchanged screen geometry
across portrait/landscape A4/Letter. Check actual default/reference Pandoc output,
paired drawing extents, SVG content and template properties. Open every final PDF
and native Word page. Preserve the original failed pages and helper failures.

Run project, full built-browser, native, Rust formatting, strict Clippy and Rust
tests, explicitly including actual Pandoc cases. Keep earlier archives immutable.
Report OS clipboard acceptance separately.

Scaling ensures the whole figure fits the tested page area; it cannot guarantee
comfortable print size for arbitrarily dense diagrams. Landscape or narrow content
areas can make labels small. Multi-column/table-cell constraints, unusual exact
paragraph line heights, large type, implicit defaults in other viewers and sensible
multi-page continuation for very long diagrams remain separate verification/work.
The broader Typora goal is not completed by this change.
