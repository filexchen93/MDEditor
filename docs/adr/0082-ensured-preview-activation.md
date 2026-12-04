# ADR 0082: Derive nested preview activation from the ensured parse tree

Date: 2026-10-21

Status: Accepted (verified 2026-10-22)

## Context

A pre-existing nested Mermaid test intermittently expected body offset 34 but
received 30. `collectProgressiveDecorations` traverses the tree returned by
`ensureSyntaxTree`, yet the fenced diagram/formula branch read container prefixes
from `syntaxTree(state)`. With CodeMirror language 6.12.4 these can be different
trees: ensuring advances the mutable parse context without replacing the tree
cached by the immutable editor state. The older tree may not contain the
offscreen list/quote prefixes. Body extraction was already using the ensured
context, so the rendered content could be correct while activation was wrong.

## Decision

Pass the existing local `tree` into `readContainerSource` for the fenced preview's
`editableFrom`, just as traversal and container presentation do. Keep the
existing parse budget and fallback. This is one expression substitution; it
adds no parser work, document transaction, source rewrite or state cache.

## Verification design

- Add fourteen model cases: Mermaid and LaTeX in seven list/quote/task containers,
  after an initial viewport's worth of Chinese/English paragraphs. Complete the
  parse context using the public API, then assert the editor state's cached tree
  is still the original partial tree. This constructs the API condition directly
  without changing the production timeout or relying on processor speed.
- Against the authenticated prior product source all fourteen cases fail the
  body activation offset; after the substitution all fourteen pass. The source
  body, document and selection assertions remain intact.
- Add fourteen browser cases that open the full document through the existing
  native adapter mock, scroll to the nested block, use mouse/keyboard activation,
  insert one character and undo it. Select all and dispatch a public copy event
  to compare the complete Markdown; virtualized DOM lines are not a full-source
  oracle. Browser cases verify behavior, while the controlled model cases
  establish the old-tree failure independently of background parse timing.
- Preserve the first full browser result, 1046/1047. Its single failure occurs
  after the immediate Home position check passes: a test reads a recreated
  iframe's null body before preview content exists. Wait for the same visible
  source-mapped preview content used by setup, then read geometry. Keep the
  immediate key event, six observed frames, scroll thresholds, source assertions
  and default timeouts unchanged. Repeat that case and rerun the full suite.

## Consequences and limits

Correct nested prefixes no longer move the initial edit into container markup.
The same source tree now determines rendering and its activation offset. This
does not change the parser, grammar, renderer, serialization or file format.
It resolves the demonstrated stale-tree cause of this test failure; it does not
establish that every historical intermittent failure shares that cause.

Both complete project checks pass 94 files / 2846 unit tests. Fourteen focused
browser cases pass; the corrected Home case passes twenty repetitions, all 120
observed frames at 47px. The final full report records 1047 passed, no unexpected,
flaky or skipped tests and no global errors. The first 1046/1047 run remains in
the archive. All 162 frontend files are identical across both complete runs;
270 source/test/configuration inputs are fingerprinted. The final browser job
handle expired before its shell exit code was observed, so that code is recorded
as unknown. Its completed report and independently released listener are retained.

Physical IME input, native foreground measurement, system clipboard and the other
overall Typora acceptance items remain separate open work. See the
[audit](../ENSURED_TREE_PREVIEW_AUDIT_2026-10-21.md) and
[sealed evidence](../assets/ensured-preview/README.md).
