# 0019: Print pagination and resource readiness

- Status: Accepted
- Date: 2026-10-01
- Related: [0013](0013-export-presets.md), [0006](0006-preview-security-model.md)

## Context

The shared HTML export treated tables, code blocks and blockquotes as indivisible print blocks. An actual 11-page Chinese document left headings behind on prior pages and omitted the end of a 900-character code line. CSS inspection alone did not expose the missing printed text.

The print iframe called `window.print()` immediately on load. Images can still need decoding and fonts can still need layout preparation. A failed image did not produce a useful application error. On this Windows machine, the previous CJK fallback also produced visually similar radical characters in PDF text extraction, including a different character for 页.

## Decision

- Keep the canonical Markdown and the shared sanitized HTML pipeline. Limit pagination rules to print: allow tables, code and quotes to fragment; keep headings with following content and ordinary table rows together; repeat table headers; wrap code lines without horizontal scrolling; apply widow/orphan limits.
- Prefer Microsoft YaHei before Noto Sans SC and Microsoft YaHei UI in the export body and print margin font stack. The installed Microsoft YaHei face preserved the actual Chinese characters in this machine's PDF. Other platforms retain their available fallback fonts; font embedding and character mapping must be checked in their own environments.
- Give dark-theme blockquotes readable print ink on white paper; the screen's pale quote color must not carry into print output.
- Move iframe printing into `packages/ui/src/print-export.ts`. Keep the existing sandbox and CSP boundary. Await load, `document.fonts.ready` and each image's `decode()` before printing. Bound each preparation stage to 15 seconds. Report failed image order and description; remove the frame on failure, `afterprint`, or the existing 60-second fallback.
- Add PDF.js as a pinned development dependency. Browser regression prints the HTML downloaded from the actual export controls and checks PDF content, coordinates, repeated headers, page counters, external links and resolved internal destinations. It does not enable a test-only PDF outline flag.

## Consequences and verification limits

Long lines remain complete in the printable area. Screen HTML keeps its scrolling code presentation; print uses wrapping. Source, revision and file bytes are not changed by output preparation. A document with broken images now receives a retryable application error before its print dialog opens.

The 11-page A4 stress fixture includes Chinese, emoji, combining characters, 55 table rows, 55 code lines, a long unbroken code line, a multi-page table cell and 40 quote paragraphs. A three-page Letter landscape fixture checks chapter and manual breaks without an extra blank page. Poppler renderings supplement automatic PDF text/geometry checks. Resource timing and timeout tests instrument browser promises, while the native test uses actual WebView font/image readiness and intercepts only the print-dialog invocation.

Headless Chromium exercises the shared HTML print layout; it does not prove Windows printer-driver behavior or a saved file from the system dialog. The generated PDFs have no outline/bookmarks. Bookmarked direct PDF output and DOCX reference templates remain open work, and this decision does not close the complete Typora parity objective.
