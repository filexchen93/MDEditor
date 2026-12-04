# 0041: Nested literal body editing

- Status: Accepted
- Date: 2026-10-12

## Context

Literal selection detection climbed to the document's direct child. A fenced
code block or block formula inside a quote or list was treated as prose.
Multiline replacement and default Enter could omit its outer prefixes and move
the retained body out of the container. Fence collision detection examined
physical lines containing those prefixes.

## Decision

Find the nearest literal block and derive body bounds and parsed outer prefixes.
Delimiter, language and structural-prefix endpoints keep the source path.
Recognize a complete formula from a local paragraph after removing only its
parsed container prefixes. Retain the 32768-character formula editing budget.

For nested fenced code and complete multiline formulas, delete body selections
locally and prefix only newly inserted physical lines with the current container
continuation. Payload spaces, tabs, Markdown punctuation and literal quotes stay
content. Enter and Shift+Enter preserve the container and body indentation with
a single literal line break. Independent prose lanes keep balanced styles and
links. Compose changes and main-selection mapping into one history operation;
later typing remains a separate undo step. Source mode and read-only/composition
guards retain their contracts.

Literal input does not recover Markdown link destinations or carry prose style
flags. Formula bodies also bypass Markdown marker wrapping/pairing, like code.
This applies to selected text and collapsed carets, including link-shaped
characters and individual asterisks. Multiline prose typing inherits its context;
block paste keeps payload formatting and resumes at the retained following
prose. These remain distinct operations when mixed with a literal body lane.

Check newly formed closing runs after removing the transported outer prefix.
Grow only existing fence marks, preserving language, code and other content.
Ordinary fenced-code caret recognition materializes only its current line's
prefix context rather than walking the complete code block on every keystroke.

## Boundaries and verification

This extends [ADR 0037](0037-literal-block-selection-editing.md) and
[ADR 0040](0040-nested-tables-and-container-presentation.md). It covers endpoints
inside the same supported literal body and independent prose selections.
Prose-to-nested-literal endpoints, complex joins, indented-code selection
transport, nested formula/diagram preview adaptation and physical system IME
remain follow-up work. It does not establish complete Typora parity.

Regression fixtures cover seven list/quote/task layouts, exact source, literal
whitespace, forward/reverse selections, caret/main-selection mapping, fence
collisions and independent undo. Browser checks use actual keyboard and system
clipboard actions. Desktop checks use WebView handlers with complete keyboard
and clipboard events; those events do not prove OS IME behavior. Acceptance and
artifact identity are recorded in [the implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).
