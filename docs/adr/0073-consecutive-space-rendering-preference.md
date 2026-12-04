# 0073: Preserve consecutive spaces in reading and output

Status: Proposed (2026-10-18; implementation and feature output checks passed; full native gate 100/102, OS clipboard access acceptance remains incomplete)

## Context

Hybrid editing preserves visible source spaces, while reading and output collapse
ordinary space sequences. The existing line-break preference does not address
that difference. Typora's [whitespace guide](https://support.typora.io/Line-Break/)
offers a separate preference for consecutive whitespace.

The fresh styled-HTML baseline also shows inline code with four literal spaces
occupying one monospace cell. Fix that independently using `white-space:
break-spaces` on inline code and inheritance within `pre`; keep its raw code text
unchanged rather than introducing nonbreaking characters into copied code.

Actual DOCX then exposed Pandoc 3.12's HTML reader collapsing inline code text,
including when inline whitespace CSS is present. In the existing DOCX-only HTML
adapter, annotate inline code with its literal text. A bundled, text-only Pandoc
Lua filter restores that Code string and removes the internal attribute before
writing Word output. It does not evaluate document expressions, paths or raw
output, and does not change shared HTML or clipboard content. Keep the existing
sandbox, package validation and process limits. This native conversion change
also requires the Rust quality gates and a real Pandoc Unicode/literal test.
The filter uses Pandoc's documented [Code text API](https://pandoc.org/lua-filters.html).

## Decision

Add an opt-in, strictly persisted `preserveConsecutiveSpaces` boolean, default
false. Place its control beside the existing reading/output line-break preference.
Keep the two policies independent, including persistence, cached documents and
previews with unchanged source revisions.

Preserve runs of two or more ordinary U+0020 spaces in derived visible prose.
Use portable nonbreaking/ordinary space sequences so browser and Word output keep
the visible count while long sequences retain wrapping opportunities. Do not turn
an entire long run into one unbreakable string or rely on CSS ignored by DOCX.

Apply the policy to sanitized derived HTML text, including across inline element
boundaries. Preserve element structure and attributes; exclude code, preformatted
content, math, diagrams and formatting indentation between block elements. An
explicit line break or replaced element ends a space run. Tabs, authored Unicode
spaces and Markdown structure keep their existing meaning.

Do not rewrite Markdown or change editor wrapping, source selection, revision,
undo, clipboard formats or the line-break preference. Reuse the common reading
and export renderer for HTML, PNG, printing, native PDF and DOCX.

## Validation

Capture the same five-step fixture before and after. Measure actual rendered gaps,
not just source space counts. Cover independent line-break combinations, cross-inline
runs, links/attributes, HTML entities, literal content, block indentation and long
sequences at narrow widths. Verify actual native PDF gap positions and DOCX space
counts, inspect sample PDF/Word pages, and preserve source bytes and undo evidence.

Keep previous immutable archives unchanged. Current native clipboard text fixture
matches do not establish all rich cross-application formats. The overall Typora
goal remains active.
