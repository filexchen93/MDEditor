# 0077: Readable flowchart continuation

Status: Proposed (2026-10-19; implemented and validated on 2026-10-20; broader acceptance remains open)

## Context

ADR 0076 prevents cropped figures but the fresh Letter landscape/wide-margin PDF
still reduces twelve Chinese nodes to about 5.6pt. It occupies a whole page,
leaving large areas around preceding and following text. The source, paper and
actual default/reference Word baseline were recaptured on the fixed current build.

A first vector-fragment experiment restores roughly 12pt labels and retains all
nodes. Fixed-size fragments alone do not solve pagination: captions orphan in
Word, the direct Pandoc probe synthesizes a head title, and the browser output
has five pages with excess whitespace. These outputs are diagnostics, not an
accepted implementation. Use the real DOCX preparation/filter path and keep a
caption with its drawing before comparing pages.

## Implementation

Add a discoverable flowchart layout choice beside export settings. Keep whole-
figure scaling available. Readable continuation derives vector parts from the
actual sanitized Mermaid layout, cutting only in gaps between nodes and labels.
Retain the canonical Markdown, screen image, graph coordinates, edges, original
colors and text; do not rasterize or infer a replacement graph. Keep source-
direction ordering and identify continuations clearly. Preserve a complete
screen figure in styled HTML; paginated parts belong to print and DOCX output.

Use PDF paper geometry and verified app-owned DOCX template geometry separately.
Imported templates remain immutable; recheck their identity at native export.
Unsupported or indivisible layouts retain the complete figure with an explicit
notice. Do not claim arbitrary diagrams or other viewers are accepted.

The choice defaults off and participates in saved export presets. Nodes, text,
edge labels and stroke padding define protected intervals. A maximum of 32
derived parts and the existing media budget bound expansion. Short flows retain
their complete image; long flows can use a safe gap in the first-page remainder
even when the complete graph would fit a later empty page. Preserve logical
direction order for BT/RL as well as TB/TD/LR.

For browser/PDF output, a sandboxed script-disabled print-layout probe measures
the prefix with final print styles, fonts and embedded images. Time and prefix
bounds apply only to this optional measurement; conservative fallback remains.
Remove the first heading's print-only collapsed top margin. Leave graph spacing
and authored font settings unchanged. The screen and PNG retain the original.

For DOCX, derive geometry from the checked application-owned template separately
from PDF preferences, and recheck template identity on export. Use a conservative
100pt first-part budget because Word paragraph pagination is not available in the
app. Remove the original only in the private DOCX copy. Bundled scalar-caption
Lua emits escaped 9pt paragraphs with keepNext/keepLines. Imported templates and
canonical Markdown remain unchanged.

## Evidence and remaining acceptance

Compare actual PDF and Word pages, not package text alone: legible labels, all
nodes/edge labels exactly once in visible output, sensible continuations, captions
attached to their image, original before/after text and no synthetic title.
Exercise long/short flows, branches, grouped nodes, direction variants, non-flow
diagrams, paper/template changes, saved presets, narrow panels, keyboard access,
source/history preservation and existing export contracts. Repeat full project,
browser and native checks plus Rust/Pandoc gates when native changes land.

Six browser PDF cases and ten default/reference Word continuation documents have
visible labels around 12pt, complete nodes/conditions and continued directions.
The A4 native PDF is two pages; the Letter landscape browser PDF uses four pages
to preserve readability. The complete browser gate is 1021/1021. Final logs,
counts and health findings are recorded in the
[five-step audit](../FLOWCHART_CONTINUATION_USABILITY_AUDIT_2026-10-20.md).

Word's conservative first fragment can leave substantial whitespace and increase
page count. Header/footer appearance in EMF page capture remains inconsistent;
Word PDF and other viewers are unverified. Repeated project checks also surfaced
intermittent pre-existing list, formatting-state and table-boundary tests. The
same complete unit suite passed with one worker. Retain all failures and track
their cause separately instead of relaxing assertions or parsing time budgets.

Keep earlier evidence archives immutable. The overall Typora objective remains
active, including the existing system clipboard and Word PDF verification gaps.
