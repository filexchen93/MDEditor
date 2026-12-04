# 0020: DOCX references and bounded Pandoc conversion

- Status: Accepted
- Date: 2026-10-01
- Related: [0013](0013-export-presets.md), [0019](0019-print-pagination-and-resource-readiness.md), [0006](0006-preview-security-model.md)

## Context

DOCX export used the optional Pandoc installation with its default styles. Print presets did not provide a way to retain an organization's Word styles, page settings, headers or footers. Pandoc processes had no deadline, and a successful exit could hide missing images that had been replaced by alt text.

## Decision

- Provide one active DOCX reference in the export menu, with file selection, replacement and restoration of default styles. Explain that reference body content is excluded and DOCX uses the reference rather than HTML/PDF print presets.
- Send explicitly selected file bytes through the existing Base64 boundary. The frontend receives only the reference's display name and opaque ID; it cannot supply native reference paths. Store an immutable app-owned copy and commit its versioned pointer with atomic save. Preserve the old selection on failed import. Never modify or remove the user's original file.
- Bound imported files to 16 MiB, expanded contents to 32 MiB, XML parts to 4 MiB and entry count to 1,024. Read ZIP entries through their CRC checks; validate required Word parts, XML structure and normal DOCX content type. Reject path escapes, encrypted entries, DTDs, macros, embedded programs and external relationships other than hyperlinks. Normal embedded images, styles, headers and footers remain supported.
- Serialize reference operations within the application, verify the stored copy's fingerprint and require the currently selected opaque ID. Take a validated byte snapshot before opening the export destination and copy it into the private conversion directory. Changed copies and stale IDs produce retryable errors. Resetting damaged settings removes only a valid app-owned copy, leaving unknown files untouched.
- Extract reference storage and Pandoc conversion into native modules. Keep Pandoc's sandbox, null stdin and private temporary files. Capture bounded logs without pipe deadlocks, hide Windows console windows, limit version detection to five seconds and conversion to sixty seconds, and kill/wait on timeout.
- Read bounded structured Pandoc logs. Only the known missing-translation warning types may complete export, with a visible notice that generated labels use a fallback language. Missing images, unknown warnings and errors leave the destination unchanged. Validate the generated DOCX package before atomic save. Frontend image validation identifies the image's ordinal and description when its source has not been safely embedded.

## Verification and limits

Rust tests cover immutable copies, replacement, default reset, stale IDs, changed copies, invalid import preservation, unsafe packages and termination of a process that does not finish. Two explicitly invoked integration tests use actual Pandoc 3.12: one checks reference fonts, landscape page properties, headers, footers, table, code, Word math, embedded image and external hyperlink, while confirming that template body text is absent and default output is distinct; the other confirms missing images fail instead of silently exporting alt text.

Browser tests exercise selection, reload persistence, reference ID transport, failed selection, reset and damaged settings without disabling HTML/PDF controls. Native regression optionally uses the actual reference fixture and Pandoc on PATH, exercises the real file-byte import and converter, and verifies the saved ZIP parts. Only the native save-dialog destination is supplied by the WebDriver fixture; it does not certify a manually operated Windows Save dialog.

OOXML properties and body-resource checks do not prove Word or LibreOffice pagination and appearance. No final DOCX artifact is delivered by this software change. A supported DOCX renderer and page-by-page visual inspection remain required before declaring cross-viewer layout fidelity. PDF bookmarks and application release-performance work remain outside this decision.
