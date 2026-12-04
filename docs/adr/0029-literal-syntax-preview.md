# 0029: Literal syntax preview

Status: Accepted

Date: 2026-10-11

## Context

The multiline selection input screenshots revealed correct Markdown source but incorrect inactive hybrid rendering: a literal asterisk showed its escape backslash, and the link title appeared beside its label. These are reading and editing continuity defects, independent of the replacement transaction.

## Decision

Derive escape and link-title decorations from Lezer nodes. Replace only a valid escape's leading backslash when its two-character literal is inactive. Keep the escaped character as normal editor text. Its own range determines activation, so unrelated punctuation in the paragraph remains hidden while the writer edits another literal.

Hide a link title together with whitespace following its URL. Use the containing link or image as its activation owner. When the link is active, reveal the original title and whitespace with the existing syntax styling. Split hidden title ranges at source line boundaries; never replace a line break through a view plugin. Multiline title source lines retain their line boxes.

Reuse the existing hidden-syntax widgets and their exact source metadata. Mode changes, source reconstruction, copy and undo retain the original source. Invalid escapes, code content and URL content do not acquire escape decorations. Exclude these new literal syntax decorations from extension-owned source, including active mathematical formulas and front matter.

## Consequences

State tests establish exact ranges, activation owners, clipped viewports, invalid escapes, code, formula guards, disabled math features and multiline title boundaries. Browser tests verify visible text and calculated bold style, activation, exact source and math editing. The multiline browser and native WebView flows also assert the inactive link's visible text before capturing screenshots.

This improves the specific reading defects observed in retained screenshots. It does not establish complete Typora parity, real operating-system IME, arbitrary structural selection endpoints, rich partial copy, large-document performance or release quality. Multiline title line-box compaction remains separate from hiding its metadata.
