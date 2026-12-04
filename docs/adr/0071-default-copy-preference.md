# 0071: Default plain-text clipboard preference

Status: Proposed (2026-10-18; application behavior validated, OS clipboard acceptance pending)

## Context

The explicit copy commands in ADR 0070 do not configure ordinary copy/cut.
Typora's [clipboard guide](https://support.typora.io/Copy-and-Paste/) describes a
preference that supplies Markdown to plain-text destinations while retaining HTML
for rich editors. Fresh screenshots show no corresponding choice in our Editing
settings. They also expose inherited nowrap text clipping within that panel.

## Decision

Add an opt-in "Copy Markdown as plain text" checkbox to existing Editing settings.
Persist a strictly validated boolean with a false migration/default value. Feed
it through the editor preferences compartment and its existing equivalence check,
including initialization and activation of cached documents. Do not recreate the
editor or dispatch document changes when the preference changes.

In hybrid mode, ordinary copy and cut use the bounded semantic Markdown selection
serializer for text/plain and the matching internal Markdown flavor. Preserve the
independent sanitized text/html flavor. Source mode retains exact selected source.
Ordinary copy retains its established selected-source fallback if semantic parsing
is incomplete or its serializer cannot provide a complete bounded fragment; this
differs from the explicit command's retry result. Do not emit truncated fragments.
Existing empty-carets and multiple-range paths remain available.

A table preview rectangle supplies standalone GFM when enabled and keeps TSV when
disabled. Preserve the selected column alignments in both its Markdown and HTML.
Inline text selected inside a cell must remain an inline fragment. Toggling the
preference must preserve table selection, document text and editing history.

Reset white-space within the settings panel and constrain its single grid column
so labels, values and explanations wrap within the available width. Preserve the
existing menu, tabs and scrolling behavior.

## Validation

Keep new captures and baseline failures separate from ADR 0070 evidence. Verify
both values, persistence, cached documents, raw source, semantic links, tables,
cut, internal paste, selection, undo and narrow settings geometry. Synthetic DOM
ClipboardEvent payload checks establish application formats, not OS clipboard
interoperability. The previous native system-read failures remain unverified and
must not be relabeled as passing because this preference can be tested in-process.
No RTF, physical IME, screen-reader or full Typora parity claim follows from this
stage.

The fixed build passes 2644 unit tests in 85 files and all 930 browser tests.
Three independent native combinations pass 6/6 each, including automatic table
caret placement, this preference and actual PDF output. The final 100-test native
run passes 98 and fails the two existing OS clipboard content-match checks.
Application event payloads, source restoration and actual PDF/DOCX workflows pass;
the complete native gate remains failed. Preserve that distinction and the raw
evidence in the dated copy-preference audit.
