# 0078: Padding-aware split preview scroll boundaries

Status: Proposed (2026-10-21; implemented and validated; broader acceptance gaps remain)

## Context

The editor uses 48px top padding and 140px bottom padding. CodeMirror block
positions are relative to the first text line. The current source scroll anchor
passes scrollTop directly as a block coordinate and omits padding on reverse
navigation. In the fresh twelve-node fixture, Ctrl+Home leaves the source title
visible while the preview scrolls to 157px and hides its title. Ctrl+End shows
the source's final paragraph while the preview remains at node 5–7.

Existing tests establish bidirectional movement, but not visible document
boundaries or semantic alignment after geometry changes. The previous flowchart
continuation archive remains immutable.

## Implementation direction

Use measured CodeMirror document padding when converting between scroll and
block positions. Add an optional start/end edge to transient source scroll
anchors. Keep logical line/fraction coordinates for interior reading and saved
session compatibility. Treat the visible final text line as the document end,
independently of extra bottom whitespace.

Map boundary anchors to the preview viewport limits, retaining its first-page
inset. Derive matching boundary anchors from manual preview scrolling. Keep
feedback suppression aware of the edge and observe iframe size as well as body
size, so a height-only resize preserves a preview-driven end position.

Notify after document-boundary keyboard navigation even when source content
fits in one viewport and no scroll event occurs. Do not intercept the key,
change source/selection/history, or act on composing input.

A first implementation passed boundary cases but left an offset on a distant
wrapped heading. Two problems were observed: CodeMirror can compensate a direct
jump when realizing the virtual viewport, and rounded scroll coordinates can
select the preceding block at a shared boundary. Realize the logical target with the public
scrollIntoView effect, then refine its line/fraction in the following measured
frame. Suppress reciprocal feedback until completion; cancel pending refinement
on newer requests, document replacement, destruction or user input. Preserve
horizontal scroll. Keep the original alignment assertion and diagnostic output.

Give the following block a one-pixel boundary tolerance in both mappings. Retain
the expected source anchor across duplicate programmatic scroll events; compare
document edges independently of the line currently at the viewport top. Clear
the expectation on source input. Otherwise a completed mirror can mistakenly
make the source the driver, and a later height-only resize maps the preview back
into the middle of a diagram. Preserve preview ownership during layout changes.

The seven focused browser regressions and twelve existing reading, code-copy and
export contracts pass. Source, final newline and undo remain intact. No Rust
product code, dependencies, persistent session fields or image baselines change.

## Acceptance evidence

The six-step flow was recaptured. Eight boundary/navigation regressions, all
53 nested-structural selection cases, 16 clipboard cases and 12 existing
reading/code-copy/export contracts passed. Project checks passed 94 files /
2820 tests; all 1029 browser tests passed. Native focused 1/1 passed; full native
106/108 passed, with two OS clipboard matches failing. The final gates use
the same frozen product and build bytes.

Realized visible targets are measured and positioned synchronously. Hidden
editors retain deferred readiness checks; distant targets retain public viewport
realization and refinement. No-op layout changes return immediately. Actual
layout changes restore during React layout commit, before later user input.
An independent regression records Home at 47px before the old second frame
restored 907px; all six frames now stay at 47px. Historical clipboard and pointer
failures remain separately documented; their exact triggers are not proven.

Overall Typora parity remains active. Existing clipboard, Word pagination/viewer,
physical IME, performance and intermittent test issues are not closed by this
scroll change.

Native Home/End uses complete DOM keyboard events because the embedded driver
forwarded private codes literally. Physical keyboard and IME remain unverified.
See the [dated audit](../SPLIT_SCROLL_USABILITY_AUDIT_2026-10-21.md).
