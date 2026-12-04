# 0032: Semantic selection clipboard fragments

Status: Accepted

Date: 2026-10-11

## Context

Copy rendered only the selected source substring. Selecting `BC` inside `**ABCD**` or a linked label therefore copied plain HTML and lost the enclosing style and target. Cutting used CodeMirror's plain clipboard path. HTML import also discarded link titles and table alignment.

[Typora's clipboard documentation](https://support.typora.io/Copy-and-Paste/) describes simultaneous rich and plain formats, semantic copying without theme styles, and configurable Markdown/plain text behavior. This change implements semantic HTML fragments alongside the established exact-source plain payload. It does not implement all Typora copy preferences, RTF, or its dedicated copy commands.

## Decision

Read the current model selection and Markdown syntax tree without dispatching changes. Traverse intersecting nodes and keep enclosing inline styles and link labels, destinations, titles and shared-reference identities. Clip visible label/content text to the source range. Preserve heading level, list/quote/task context, code language and literal punctuation, and selected table cells with their alignment. Retain selected columns across rows using empty cells where the range does not select content; never copy text from those cells. Complete escape/entity atoms decode once; partial atoms and raw metadata remain literal. Complete math uses the document profile's renderer; partial math stays literal and inner Markdown nodes are not interpreted as text styles.

Complete documents and complete top-level blocks keep the original Markdown renderer, including GFM automatic URLs and raw inline HTML in paragraphs, lists, quotes and tables. Complete reference-bearing blocks include document definitions when rendering, without copying those definitions as visible content. Full raw HTML, images, rules and code also use the existing Markdown renderer. Partial HTML/image metadata remains literal. Resolve a complete reference image with document definitions. Apply the existing final HTML sanitizer to every fragment, including generated wrappers and attributes, so copied unsafe links and HTML cannot bypass existing protection. Copy semantic tags rather than theme fonts, colors, editor widgets or source markers.

Keep `text/plain` and `application/x-mdeditor-markdown` equal to the exact selected source, including the document line separator. Trusted own-Markdown paste retains that source contract. External HTML paste retains link titles and table `align` attributes when converting back to Markdown. Copy and cut use the same payload writer; editable cut dispatches the existing `delete.cut` transaction so hybrid balanced deletion, source-mode deletion and undo keep their established paths. Read-only cut copies without deleting; composition, empty/multiple ranges and absent clipboard data defer to the existing path.

Keep the existing maximum of 2,097,152 source UTF-16 units. Require a parsed selection tree within 50 ms, cap traversal at 50,000 visited nodes and depth 64, and fall back to the existing source-fragment renderer when a rich fragment cannot be built. Complete documents and blocks use the existing renderer directly. Those limits do not prove large-document performance or complete rich copying of arbitrary raw HTML or container code boundaries.

## Consequences

Ordinary partial styled/link selections can be copied into a rich recipient without losing context, while source recipients retain exact Markdown. HTML import preserves more of the copied link/table semantics. Copy does not create an undo item or modify the document; cut and subsequent input can be undone independently. State tests compare selected HTML and immutable source; browser tests cover real clipboard shortcuts, rich paste, source preservation, cut and undo. WebView tests verify the actual handlers with DOM clipboard events, source selections and rendered styles; those events do not prove OS clipboard interoperability, Word, or physical keyboard/IME behavior.

Future work includes copy preferences and dedicated Markdown/HTML commands, RTF and recipient-specific interoperability, arbitrary raw HTML context, code transport inside containers, large selections, structural editing endpoints and collapsed block joins. The full Typora objective remains open.
