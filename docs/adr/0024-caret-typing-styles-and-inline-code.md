# 0024: Caret typing styles, partial inline code and math protection

Status: Accepted

Date: 2026-10-10

## Context

Empty-caret formatting inserted sample text or removed the enclosing style from existing content. A writer could not switch the style of subsequent input independently. Inline-code toggles treated an entire code span as one operation. Table cells replaced their whole contents on each input, making a typing-style filter affect old text as well.

## Decision

Keep Markdown as the only document content. Store caret typing intent in a CodeMirror state field, with per-range flags for bold, italic, strike and inline code. Toggling a caret changes feedback and future input without inserting placeholders or rewriting existing text. A mixed selection/caret command chooses one desired style across the ranges. Navigation, pointer selection, undo/redo, paste, structural newlines and unrelated document changes reset the pending intent; ordinary typing and deletion map its positions.

Apply the desired flags only to newly inserted text, within the original input transaction. Build a temporary local state containing neutral characters to retain the syntax of enclosing styles, then substitute the actual visible input while rendering balanced Markdown. This state is never dispatched or saved. Compose the local changes with the input and retain mapped caret positions. On an incomplete parse, retain the actual input; never dispatch neutral characters. Explicit typing intent treats punctuation as literal text, and marker pairing yields to it. Existing Markdown pairing remains available after moving the caret or resetting the intent.

Extend local text-style rendering for the inline-code command. Split its visible content at selected boundaries; keep unselected code and other styles. Choose a safe backtick fence and padding, decode visible escapes/entities when adding code, and escape literal punctuation when removing code. Classify delimiter boundaries using complete Unicode characters, including emoji; keep CodeMirror selection positions in UTF-16 units. Direct bold/italic/strike selections retain the intact-code-atom rule of ADR 0023. Typing replacements can split those atoms to preserve the style of existing code independently of new input.

Protect math ranges according to the document's Markdown profile in paragraphs, headings and table cells. Text-style commands leave mathematical syntax intact and omit it from nonempty-selection feedback. Cache ranges per immutable editor state. For a dollar-bearing paragraph longer than 32768 characters, conservatively protect the entire block rather than infer delimiters from a truncated slice; improving this bounded fallback remains separate work.

Listen for composition events in capture phase so preview cells cannot hide them. Keep candidates unchanged; apply typing styles after a single-caret composition commits. For multiple-caret composition, preserve the actual input and clear the pending intent rather than formatting the text between carets. The table-cell handler commits its final style before closing the composition undo group. Formatting commands ignore an active composition. Timers and listeners are removed with the editor view.

Table cells submit the smallest changed substring and retain their textarea throughout typing/composition. After dispatch, derive its value, source range and selection from the final parent-editor Markdown state, including any formatting changes. This keeps table borders and existing text intact and makes typing plus its style one undo action.

Annotate normalized cell input, including composition candidates, so the literal renderer preserves its existing pipe escape and `<br>` line-break transport. Escape other punctuation normally. Source-editor input has no such annotation and keeps the ordinary literal-text rules. This avoids inserting visible backslashes or turning a cell line break into literal HTML text while applying a typing style.

Retain a GFM table's pipe escape as an intact atom when splitting existing inline code, including a partial or backward selection touching either character. Keep its transport escape when adding or removing code; decoded pipe entities also gain that escape before becoming code. Map the resulting selection to the complete pipe atom so subsequent replacement cannot leave a stray backslash. Literal HTML inside existing code remains literal when code is removed.

## Consequences

Writers can start and stop a style, combine styles, and continue typing Chinese or emoji without sample text or changes to earlier content. Source may contain canonical delimiters, escaped punctuation and the existing empty boundary comments. Navigation restores ordinary source editing; pasted Markdown is not reformatted by the typing intent.

Unit tests verify source, selections, independent Markdown rendering and undo. Browser/WebView tests verify actual controls, ordinary typing and synthetic composition events, including a stable cell textarea. They do not establish real OS IME or assistive-technology support, release performance, complete cross-block editing consistency, or full Typora parity. ADR 0023's remaining caret/code/math scope is superseded by this decision; its other rules remain.
