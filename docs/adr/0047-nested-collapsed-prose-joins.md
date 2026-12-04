# 0047: Nested collapsed prose joins

- Status: Accepted
- Date: 2026-10-13

## Context

Visible paragraph boundaries inside quotes and lists were compared against a
raw-newline pattern. Quoted blank lines could fall through to ordinary character
deletion and remove style delimiters. Joining across different containers could
also leave the remaining right paragraph or item descendants in the old scope.

## Decision

Recognize neighbouring prose through a parsed prefix projection, retaining the
first paragraph's heading, list and task identity. Move the remaining right
paragraph lines and a removed right item's descendants to that continuation.
Only outer prefixes change: nested child markers and code payload remain raw.
Common item ancestors and other sibling items keep their scope. An empty
intermediate item is a navigation target, not a gap to swallow.

Use the existing retained-fragment formatter for inline styles and link targets.
Convert retained Setext titles from projected text, and map parked points through
the same projection. Shared-middle joins inherit their first destination; prefix
edits covered by another join are omitted and identical prefix edits deduplicated.
Discarded heading tails may merge with a touching join deletion without adding
duplicate style boundaries. Other conflicting replacements remain rejected.

Treat extra quote-only rows as empty paragraphs. Remove their physical rows
without changing current prose metadata or the caret's semantic position.
Complete task formulas are excluded from prose joining. Adjacent raw containers
are descended to their leaf and navigation targets actual code/formula content
or a table cell. Source mode, read-only and composition behavior remain unchanged.

Observe editor focus independently of event-handler return values. After native
focus placement finishes, use a microtask and the public EditorView DOM mapping
to refresh a missing range or a collapsed fallback at both the native content
and canonical document start. Keep valid native selections and same-task
select-all input; do not clear pending DOM mutations. Skip synchronization during
composition or after focus moves elsewhere, use the current canonical selection
and keep default pointer handling. No document or undo transaction is added.

Preserve Markdown as canonical state, compose all lanes into one undo item, and
retain the existing parsing and traversal budgets. No whole-document rewrite or
new persisted AST is introduced. This decision does not prove full Typora parity.

## Verification status

The corrected independent baseline reproduced 26 failures among 58 cases. Initial
test setup mistakenly treated normal single-character input's null transaction
as an error; the authoritative baseline uses the editor's normal input fallback.
The expanded suite has 93 cases including distinct container scopes, descendants,
headings, links, shared-middle/parked carets, empty paragraphs and raw navigation.
The final build passes formatting, compilation, lint and all 1764 unit cases in
68 files. Unit verification uses two workers after a parallel build/test run
exposed two existing parse-budget-sensitive failures; the affected 250 cases
also pass independently. Assertions and production parsing budgets remain intact.

The initial full browser run passed 666 cases and failed one canonical-caret
assertion after mode switching. Sixteen repeats passed without reproducing that
timing failure. A separate lost-native-range and 250 ms busy-frame regression
then reproduced the same caret movement in both Source and Hybrid modes. The
initial focus fix passed 66 focused browser cases but still failed the native
busy-frame case. Refreshing the actual range fixed that case and exposed
same-task select-all clobbering. The final bounded synchronization passes 115
focused Chromium cases, the full 670-case browser suite, 1764 unit cases and
six focused WebView groups, including native select-all replacement. The same
frozen build passes all 72 Edge 155 WebView cases and both fresh-process recovery
phases. Production-browser 10 MiB mixed input-to-paint P95 is 168.8 ms, outline
generation 2082.8 ms and the longest task 214 ms; all existing thresholds pass.
Frontend HTTP/file and desktop binary hashes remain unchanged. The preview and
test applications have exited. Evidence, failed iterations and actual scope are
recorded in the Typora experience implementation ledger. These results do not
claim physical OS IME, new design-audit screenshots or complete Typora parity.
