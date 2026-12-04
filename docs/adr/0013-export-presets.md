# ADR 0013: Local export configuration presets

- Status: Accepted
- Date: 2026-10-01

## Decision

The export panel provides four built-in configurations: standard document, report with title and page numbers, landscape tables, and chapter-based long documents. Users can store, explicitly update, and delete named personal configurations in the existing local settings record.

A configuration contains paper size, orientation, margins, top-level heading page breaks, header/footer templates, and PNG scale. Applying a preset updates the same settings consumed by existing output commands; it does not create a separate rendering pipeline or modify Markdown. Themes and document CSS retain their existing controls.

Personal storage is limited to 12 configurations. Names are trimmed, limited to 32 UTF-16 code units, and reject control characters; matching names use case-insensitive comparison and the UI identifies an update explicitly. Settings restoration bounds inspected records, ignores invalid or duplicate names, and parses each configuration through the same validated settings fields. Nested arrays cannot recursively load presets. Built-in configurations are always available independently of personal storage.

`ExportControls` owns presentation and transient name/selection state. The application retains settings persistence, rendering, native file authorization, optional Pandoc detection, and output commands. Keeping these responsibilities separate allows later DOCX template and output-error work without expanding the application shell's inline panel.

## Verification

Unit coverage verifies bounds, duplicate names, invalid layouts, template controls, and migration from existing settings. Browser flows check built-in application, named persistence across reload, explicit updates, deletion, the storage limit, output CSS, unchanged Markdown, and accessibility in paper and narrow dark layouts. Native WebView verification is recorded separately from browser contract checks.
