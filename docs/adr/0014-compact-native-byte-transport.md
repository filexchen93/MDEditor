# ADR 0014: Compact native byte transport

- Status: Accepted
- Date: 2026-10-01

## Context

The native application diagnostic found that preparing and submitting two 1 MiB saves occupied about 415 ms of the UI thread. Document and image bytes crossed the JSON bridge as numeric arrays, creating large temporary JavaScript arrays and verbose JSON before the native operation could start.

## Decision

Use canonical, padded standard Base64 strings for byte fields at the desktop/native bridge. This applies to document reads and events, ordinary saves, save copies, recovery snapshots, image data imports, and HTML/PNG/DOCX export requests. Paths, fingerprints, and other metadata stay in the same structured requests. The frontend and native implementation ship together; numeric-array wire payloads are rejected rather than supported as an alternate protocol.

The application-facing adapter continues to accept and return `Uint8Array`. Native handlers continue to work with `Vec<u8>` after deserialization. Base64 is transport encoding only: Markdown, source encoding, BOMs, line endings, recovery files, imported images, and exported files retain their original bytes and formats. Existing authorization, path validation, size limits, fingerprint checks, and atomic file operations still apply.

The frontend codec uses native typed-array Base64 methods when available. Older WebViews use 24 KiB chunks, divisible by three, avoiding both large argument spreads and padding between chunks. Decoding rejects invalid characters, whitespace, missing padding, and nonzero unused trailing bits before calling either decoder. Rust uses the already present strict standard Base64 engine and a shared Serde byte adapter. Malformed byte fields cannot construct a save request.

This reduces the representation and temporary allocation cost without moving document state into a separate native store or changing file permissions. It does not eliminate all copies, make JSON streaming, or establish a complete application performance result.

## Verification

Codec and native DTO tests cover empty files, all byte values, byte views, BOMs, Chinese/emoji, CRLF, padding/chunk boundaries, large payloads, metadata preservation, and malformed input. The browser native mock requires string payloads and returns the same wire format, exercising existing adapter flows. Real WebView and cross-process restart checks verify the native integration and on-disk data separately.

The application diagnostic uses the same Base64 encoding strategy and records the selected native/fallback path, payload preparation, synchronous invocation, submission-to-paint time, actual saved bytes, and corpus hashes. Performance evidence and its build/sampling limits are recorded in [the baseline](../../tests/performance/BASELINE.md).
