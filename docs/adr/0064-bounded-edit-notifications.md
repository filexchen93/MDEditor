# ADR 0064: Bounded edit notifications

Date: 2026-10-16

Status: Accepted

## Context

The application requested a complete Markdown string from CodeMirror on every
document change. The receiving workspace reducer only needed a revision advance,
whether the document was empty, and its final-newline state. Flattening the
document on each keystroke made application input more expensive than the
standalone editor benchmark, which did not install that callback.

## Decision

- Add an opt-in `onDocumentChange` notification containing CodeMirror's UTF-16
  document length and final-newline state. Inspect at most the final document
  character, serialized with the configured line separator. This also preserves
  the previous trailing-CR behavior when LF is the configured separator.
- Keep `onTextChange` as a compatible, opt-in full-text callback. Consumers that
  request it still receive the complete configured-line-ending text on every
  document change. Selection-only changes trigger neither callback.
- Use metadata notifications in the application shell. Update revisions, dirty
  state, final-newline status and the empty-document standby state immediately.
  Do not debounce these safety-related transitions.
- Continue reading canonical Markdown explicitly for save, recovery, export and
  other operations that require a snapshot. No DOM, HTML or derived metadata
  becomes a source of document text. Encoding and disk-write rules are unchanged.
- Measure the native application separately with public element input, DOM
  selection, visible revision state, frame opportunities, undo and a final
  canonical-copy SHA-256 check. Record the actual event that starts each sample.
  This diagnostic does not establish physical-keyboard, OS IME, display scanout,
  split-preview or Release-build performance.

## Consequences

Application edit notifications no longer require a whole-document string copy.
The legacy snapshot callback remains available, with its existing proportional
cost. Recovery and statistics retain their existing scheduling and remain enabled
during diagnostics. Paired runs on immutable before/after executables are needed
before attributing measured changes to this decision.
