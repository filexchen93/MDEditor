# 0023: Partial text style transactions and current-image entry

Status: Accepted

Date: 2026-10-10

## Context

Wrapping a source substring can join its Markdown delimiters to existing marks. Removing bold at the beginning or end of a styled word can produce invalid markup; applying bold to a mixed selection can invert each fragment separately. A format transaction could also merge with subsequent typing in undo history. The image toolbar always inserted or imported an image even when the caret was on an existing image.

## Decision

Keep Markdown as the document state. For nonempty bold, italic and strike selections, collect editable spans and use a completed syntax tree to expand changes to complete intersecting styles, links and inline atoms. Merge shared scopes before producing local replacements. Choose one operation across all selected meaningful content: remove the requested style when every selected fragment already has it, otherwise apply it uniformly. Preserve other styles, link destinations/titles/definitions, structural marks, image syntax and code blocks. Inline code and escaped characters remain intact atoms for these text-style commands.

Render balanced delimiters from the affected source pieces, escaping literal Markdown punctuation where required. Separate adjacent or otherwise ambiguous delimiter runs with the empty HTML comment `<!---->`. Both the editor parser and the independent export parser must agree on the visible text and per-character styles. Hybrid rendering hides these boundary comments; source mode exposes the canonical markup. Literal comments in code, URLs and other opaque syntax are not hidden. Selection mapping accounts for delimiters and escapes and retains reverse selections and the main range of multiple selections.

Build inserted multiline text using CodeMirror Text with logical LF positions; the editor's configured line separator remains responsible for CRLF serialization. Use the returned completed tree throughout the operation rather than falling back to the state's earlier partial tree. If parsing does not finish within the 50 ms budget, preserve the original document and selection; background parsing can complete before a retry. Use indexed span lookup and start traversal at the affected enclosing node rather than revisiting all document siblings for every scope.

Isolate each formatting command in undo history, so subsequent typing and formatting undo separately. Toolbar feedback ignores table skeletons, code blocks, reference definitions, images, horizontal rules and boundary comments when assessing selected editable text.

The image toolbar and command palette open existing image operations when the caret or selection identifies an image. Otherwise they retain insertion/import behavior. Closing or applying the image dialog restores editor focus after the modal unmounts.

## Consequences

Partial and mixed selections preserve their text and remaining styles, including nested combinations and selections crossing headings, lists and table cells. Source inside an affected scope may use canonical delimiters, escapes and empty boundary comments; undo restores the original source. Text outside the affected scopes is retained.

This decision covers nonempty bold, italic and strike selections. Empty-caret behavior, mixed caret/nonempty selections, the inline-code command's own partial-toggle rules, math boundaries and remaining cross-block editing behavior continue under the editing-usability objective. Large selections may require a retry after parsing. Browser and WebView evidence does not establish real OS IME or assistive-technology behavior, release performance, or complete Typora parity.
