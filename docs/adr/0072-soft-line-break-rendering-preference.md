# 0072: Preserve Markdown soft line breaks in reading and output

Status: Accepted (2026-10-18)

## Context

Hybrid editing displays source lines, while reading and output use the current
CommonMark default and collapse a paragraph's single newline. Fresh screenshots
show that the application offers editor visual wrapping but no choice for this
rendering difference. Typora's official whitespace guide offers independent
rendering preferences and distinguishes source newlines from explicit hard breaks.

## Decision

Add a strictly validated, persisted `preserveSoftLineBreaks` boolean, default false.
Expose it in the existing Editing settings with its output scope and a source
preservation explanation. Keep editor visual wrapping independent.

Pass the preference to the shared Markdown renderer used by split reading and
HTML, PNG, system printing, native PDF and DOCX output. Refresh split reading when
the preference changes, including documents with unchanged revisions and cached
tabs. Cancel obsolete preview work through the existing effect lifecycle.

Use the renderer's Markdown soft-break handling rather than rewriting the source,
injecting CSS whitespace rules, or transforming text inside code, math or raw
HTML. Explicit Markdown hard breaks and authored HTML break elements retain their
existing meaning. The source, selection, revision and undo history must remain
unchanged by the preference itself.

The default renderer, clipboard HTML and hybrid editing remain governed by their
existing contracts. This preference is explicitly for reading and export; it does
not configure consecutive spaces or change Shift+Enter's canonical source syntax.

## Validation

Capture the same five-step fixture before and after. Check immediate preview
updates, persistence, cached documents, exact source and independent undo. Cover
paragraphs, lists, quotes, footnotes, explicit hard breaks and literal content.
Validate actual styled/unstyled HTML, PNG and the public print frame; validate
actual native PDF positions and DOCX line-break structure. Do not count synthetic
print or clipboard probes as operating-system interoperability.

Keep previous immutable evidence unchanged and retain the overall Typora goal as
active. The fixed application passes 2645 unit tests in 85 files, all 943 browser
tests and all 101 native tests. Two focused native runs validate actual PDF/DOCX
output, source, selection and undo; sample native PDF and Word pages were inspected.

The two previously failing system clipboard checks pass in this final native run.
Their scope is read-only ordinary text and explicit Markdown/HTML-code text/plain
fixtures. No new read permission was granted. This does not establish all rich
clipboard MIME formats, cross-application pasting, physical IME or complete parity.
