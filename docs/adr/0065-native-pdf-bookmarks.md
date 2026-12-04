# ADR 0065: Native PDF export with heading bookmarks

Date: 2026-10-16

Status: Accepted

Related: [0006](0006-preview-security-model.md),
[0013](0013-export-presets.md),
[0019](0019-print-pagination-and-resource-readiness.md)

## Context

The existing Print / PDF action opens system printing. Browser layout tests
converted exported HTML in a separate headless page, proving pagination and link
behavior there but not a native application PDF containing heading bookmarks.
[Typora's outline documentation](https://support.typora.io/Outline/#export-with-outline)
describes automatically generated PDF outlines.

A standalone hidden WebView2 experiment on the installed Edge 155 runtime
confirmed nested Unicode bookmarks, correct destination pages, duplicate titles,
live internal/external links and tagged output. This is capability evidence;
application acceptance must exercise the actual export menu and adapter.

## Decision

- Add a direct **Export PDF** action and searchable bookmark command, independent
  of Pandoc. Preserve the existing system-print action. The optional adapter
  capability lets browser/older adapters disable direct PDF with useful guidance.
- Reuse the current sanitized HTML, image/diagram/math resolution and print
  presets. Send HTML with the existing strict Base64 byte transport. Keep
  canonical Markdown, revision history, source files and recovery unchanged.
- Render in a hidden, unfocused, private WebView2 window. Serve each document
  once through an in-memory custom protocol scoped to its exact native window
  label. Deny other navigation, cache no HTML, disable page scripts and provide a
  native response CSP independently of document markup.
- Validate UTF-8 and a 64 MiB source bound. Use an HTML5 parser to reject real
  script, frame, iframe, frameset, object, embed and refresh elements before
  creating a renderer. Use scripts-disabled tree construction with foreign
  namespaces. Preserve escaped code, quoted attribute content, comments
  and CSS/title/textarea raw-text contexts. Do not serialize or rewrite Markdown
  or otherwise replace the export's source text.
- The native inline-frame regression found `srcdoc` content still appearing in
  PDF despite the response `frame-src` policy. Therefore CSP alone is not the
  active-element boundary. Reject these elements independently; preserve the
  observed failing PDF and require direct native-call rejection with the prior
  destination bytes unchanged.
- Wait for document load, fonts and successful image decoding. Bound layout
  readiness to 15 seconds and overall rendering/streaming to 90 seconds. Request
  `Page.printToPDF` with CSS page size, print backgrounds, document outline and
  tagged output. Read its stream in bounded chunks, close it and enforce a
  128 MiB PDF/signature/end-marker bound.
- Choose a destination through the native save dialog. Cancellation creates no
  renderer and writes nothing. Capture the target fingerprint before rendering;
  use the existing atomic save with that authority after successful conversion.
  A changed destination or failed resource cannot overwrite existing bytes.
- Always close the render window and remove in-memory source on success/error;
  serialize concurrent export jobs. A stable private renderer profile avoids
  accumulating one profile directory per export. Test-only destination overrides
  remain gated behind the WebDriver build feature.

## Verification and limits

The final browser run passed 882 cases and the complete native suite passed 94,
including actual Word export and all three PDF workflows. The first complete
native run passed 93 and failed the long-document case because its expected
20 mm margin was not explicitly selected after an earlier 10 mm preset. The
test now selects its own required settings through public controls, preserving
the original assertions. The failure and approval-service interruption remain
in the [historical validation record](../assets/native-pdf/VALIDATION_PENDING.md).

Four actual application PDFs contain 3/4/1/11 pages and 5/5/1/6 valid heading
bookmarks. An independent reader resolves every internal link and confirms
external links, image objects and tagged structure. All 19 pages were rendered
and inspected; final full-suite PNGs exactly match the inspected focused-run
images. The highly unbalanced tall table still has a narrow first column with
excessive wrapping, an open layout-usability issue rather than an ideal-layout
claim. Chapter pagination deliberately starts the endnotes on a separate page.

Follow-up on 2026-10-17: the narrow-column issue above is resolved by bounding
cell intrinsic content width in the shared export and hybrid table styles.
The shared stress corpus now takes 12 pages with its short label on one line;
all markers, links and page bounds remain verified. See the current
[implementation record](../TYPORA_EXPERIENCE_IMPLEMENTATION.md) and
[table-column evidence](../assets/table-columns/evidence.json). The earlier
11-page acceptance record remains historical.

Require actual native PDFs with hierarchical Unicode/repeated-title bookmarks,
correct target pages, links, both A4 portrait and Letter landscape, live page
counters, images and math. Exercise failed resource preservation, undo/retry,
literal versus active HTML, renderer cleanup and the unchanged shared long-print
corpus through the actual PDF menu. Inspect independent PDF structure and rendered
pages; a separate headless conversion cannot substitute for these outputs.

The current native renderer targets Windows WebView2. Keep system printing for
other environments and runtime failures; never silently claim a fallback PDF has
bookmarks. Experimental CDP parameters require a supporting installed runtime;
surface failures with upgrade guidance. Tagged output is not PDF/UA or assistive
technology certification. This decision does not close Word page-layout, system
IME, performance-tail or overall Typora-parity work.
