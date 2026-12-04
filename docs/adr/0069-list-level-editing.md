# 0069: List level editing

Status: Accepted (2026-10-17)

## Context

A fresh writing audit reproduces Tab inserting a literal tab into the middle of
a list item. The More menu and command palette expose list toggles but no list
level actions. This interrupts ordinary outlining and hides a common writing
operation. The current audit and evidence are recorded in
[the list usability report](../LIST_USABILITY_AUDIT_2026-10-17.md).

## Decision

Add Increase/Decrease list indent to the existing paragraph/list group and shared
command metadata. Tab and Shift+Tab use the same core operation; Mod+] and Mod+[
are additional editor shortcuts. Keep the existing table navigation before list
handling, and keep literal code, math and ordinary text on their prior key paths.

Use parsed ListItem ownership to move the whole item, including its child lists,
continuation paragraphs and literal blocks. Change only container prefixes. Do
not serialize the document or rewrite list numbers, task states, text, quote
markers or final-newline policy. Compute indentation from the preceding sibling's
actual marker/content columns, including tab stops and ordered marker width.
Outdent by the actual parent-to-child column difference. A quote boundary is a
separate container and is not crossed by decreasing list level.

Adjacent selected siblings sink together under the preceding unselected sibling.
Deduplicate descendants of selected ancestors and preserve every selection and
the main range. An exclusive selection end at the next line start does not select
that item. Independent ordinary ranges retain their original Tab/dedent behavior
in the same history transaction. A first item cannot be sunk and a root item
cannot be lifted: the list action is disabled, explains its context in the
toolbar, and does not insert a stray tab. The palette checks the active document
identity before enabling an action.

Moving an item keeps the standard Markdown interpretation of following source.
For example, lifting a child before another child can make the following child
belong to the lifted item. Preserve text and order; do not promise an unchanged
hierarchy for unselected following siblings or silently rewrite them.

Require a complete parsed selected subtree. Bound each selected item to 2,097,152
UTF-16 units of normalized editor text and 10,000 line breaks; decline unavailable
or incomplete cases rather than guessing their
structure. Cache availability by immutable EditorState and syntax tree, and defer
building prefix edits until execution. Stream checks for possible math rather
than copying a large body. Isolate a level change in undo history and map carets
through the local changes, so subsequent typing can be undone independently.

## Validation

All formatting, build, lint and 2595 unit cases in 81 files pass. Nine focused
browser flows, one focused native flow, all 906 browser cases and all 98 native
cases pass. The initial complete browser run exposes a stale 27-action inventory;
update it to exactly 29 and explicitly assert both new commands while retaining
its uniqueness and layout checks. No screenshot baselines or thresholds change.

Six paired before/after steps, two narrow menus and two native captures give 16
inspected images. Preserve raw failure contexts and exact captured source. Freeze
187 source/test/config files and three build artifacts for the final full runs.
See the current audit and implementation ledger for raw results, native driver
limitations and artifact identities. This stage does not change Rust product
code, establish physical IME behavior, or close the remaining Typora experience
work.
