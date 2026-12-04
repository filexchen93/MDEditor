# 0027: Selection input and clipboard

Status: Accepted

Date: 2026-10-10

## Context

Direct typing across formatted paragraphs produced mismatched source marks, even after selection Enter/Delete had been improved. A transaction-only fix passed state tests but browser typing still used different DOM-diff coordinates around hidden marks and block widgets. Clipboard replacement also needed to preserve both retained ends without nesting pasted links or losing block structure.

## Decision

In hybrid mode, handle cancellable ordinary text beforeinput with the current CodeMirror model selection. Keep an input-handler fallback for other native DOM input paths and a transaction filter for exact matching replacements. Source mode keeps its existing source editing. Ordinary caret input, marker pairing, multiline typing, composition candidates and partial structural endpoints keep their own paths.

Reuse ADR 0026's balanced deletion in undispatched internal states. Retain selection/cursor indices for mixed and multiple ranges, then compose changes into one real transaction. Literal single-line replacement inherits the first selection's inline style and link target; replacing a whole visible label restores its original destination/title or explicit shared reference. Reuse the neutral-character renderer for punctuation, spaces, Unicode and inline code. Carry the resulting typing intent so following text can continue its style, and isolate replacement history from later typing.

Paste inserts independent Markdown outside retained left styles and links. The existing HTML/TSV conversion and trusted own-Markdown clipboard rules still apply. Classify an incoming block from multiline content or a bounded 4096-character Markdown prefix, then separate it from retained prose. Resume the first quote/list/task prefix for the right retained fragment; ordered markers increment and a resumed task is unchecked. Remove an obsolete inline boundary comment at a block seam. Place the caret at the end of actual pasted content before any suffix separator. Keep CRLF through explicit Text values.

The clipboard plugin delegates selected hybrid paste before adding its previous source-context prefix/suffix, preventing duplicate separators. Other paste paths keep their previous behavior. Cut preserves the existing exact source clipboard payload while changing deletion to the same balanced transaction; undo restores original source and selection. Do not rewrite unrelated transactions or insertions without a selection. Keep read-only and composition guards.

When a hybrid prose selection becomes a fenced code or math block, decode only complete Markdown escape/entity atoms in that prose so literal replacement punctuation does not become extra backslashes in the resulting code. Preserve code, HTML, image/link metadata and protected mathematics. Source mode and existing fenced-block unwrapping keep their exact-source behavior. Choose a fence long enough for the decoded content and retain selection direction, CRLF and undo.

## Consequences

Writers can replace visible formatted selections by typing, paste rich text/Markdown/tables through complete middle blocks, and cut while retaining endpoint formatting. Unit tests compare independent Markdown rendering and exact source/caret/history. Browser tests cover actual keyboard input and browser clipboard paste/cut as well as synthetic HTML/TSV payloads; WebView tests cover the actual editor with driver typing and DOM clipboard events. Native test preselection uses complete keyboard events through the actual handlers, then verifies an exact clipboard copy and newline-excluding selection statistics before switching modes; this is not physical keyboard or OS IME evidence.

This does not prove real OS IME, arbitrary partial structural endpoints, multiline typing replacement, cross-block Shift+Enter or collapsed block joins. Cut/copy payloads still use the established exact-source contract; balanced rich fragments from arbitrary partial selections remain follow-up work. Large mathematics, output visual QA and release performance also remain in the original goal. Runtime evidence and observed failures are recorded in the implementation log.
