# 0058: Clear text styles and consistent redo shortcuts

Status: Accepted (2026-10-15)

## Context

Removing several nested text styles requires finding and toggling each style.
The toolbar and palette do not offer a single clear operation. Typora's
[shortcut documentation](https://support.typora.io/Shortcut-Keys/) provides
Ctrl/Command + Backslash as a discoverable reference.

The visible redo control advertises Ctrl/Command + Shift + Z, while CodeMirror's
default Windows source keymap only binds Ctrl + Y. A shifted lowercase z event
can also match its unshifted Undo binding before a shifted binding is checked.
The displayed chord must execute redo consistently and must never undo when no
redo event is available.

## Decision

Add **清除文字样式** in More's Text group and the command palette, with Chinese
and English search aliases and Ctrl/Command + Backslash. Remove bold, italic,
strikethrough and inline-code styles from the selected editable text in one
transaction. Keep unselected styles, selection direction, links and their
destinations/titles, headings, list/task structure, table geometry/alignment and
protected math/code blocks. Removing inline code retains its literal text by
escaping Markdown punctuation where necessary.

Reuse the existing syntax-derived inline formatter with a combined removal mask.
Do not round-trip through HTML or serialize the whole document. Empty carets stop
subsequent styled input without changing old text; plain carets keep Markdown
auto-pairing. Read-only documents and composition handlers retain their guards.

When a clear operation rewrites source, record its actual resulting selection
through the existing editor dispatcher so redo does not infer positions inside a
replaced style envelope. The invertible typing-style effect explicitly allows
mixed selections/carets for this operation; other callers keep their existing
all-caret guard. Undo/redo of a source-changing clear and subsequent input retain
the intended plain style. Pure-caret clearing uses the existing temporary typing
intent lifecycle, including reset on navigation, undo, paste and structural input.

Handle the redo chord in a high-priority keydown handler before the default
keymap. Read the actual primary/Shift modifiers and lowercase or uppercase z;
consume the chord even if history has no redo event. Preserve composition and
read-only guards, Ctrl + Y and the existing table bindings.

## Validation

Independent Marked parsing verifies every letter's styles over 112 combinations
of nested marks, code, partial boundaries and reversed selections. Additional
cases check container/table/link protection, literal punctuation, LF/CRLF,
plain-caret pairing, pending typing styles, read-only behavior and mixed-history
continuation. Browser and native workflows verify the actual commands and focus.
Final results, screenshots and failed attempts are in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).

This operation clears the four supported text styles. Its label distinguishes
it from converting a heading/list to a paragraph or removing a link target.
