# 0052: Selection deletion and history

Status: Accepted (2026-10-15)

Date: 2026-10-15

## Context

Backspace/Delete used balanced deletion's retained content edge. Deleting ordinary
text beside a link or code span could therefore leave the caret inside that
neighbour. Deleting a styled selection could also move the caret before a visible
space. Continuing to type then changed the wrong content or lost its formatting.

Redo additionally exposed an invalid mapped range when balancing inserted marks
into a nonempty selection. Replaying source bytes alone did not restore the actual
post-delete caret or the transient typing styles needed for fresh input.

## Decision

In Hybrid mode, nonempty selections use the existing empty selection-input
transaction before the general paragraph keymap. Preserve current text styles and
place the caret at the deletion boundary or retained link/code body. A remaining
right-side label or code span owns its opening position. Completely removed links
end their target; typing styles remain available for continued writing.
Clearing all prose on a physical line ends inherited styles while retaining its
parsed heading, quote, list or task prefix. Ordinary Markdown pairing resumes on
the empty line.

Enable empty-context placement only for this deletion path. Multiline input's
empty trailing paragraph still ends inherited links. Bare carets and mixed
collapsed/nonempty selections retain their existing character and block paths.
Read-only and composition guards stay ahead of mutation.

Store typing styles through a dedicated reversible state effect. Its forward and
inverse descriptors derive positions from the replayed canonical selection,
rather than keeping coordinates from another document version. Install its
history facet with the shared typing-style extension so mode switches preserve
undo/redo behavior. Record the transaction's actual collapsed selection in a
selection-only transaction, allowing history to restore the precise caret.
Markdown remains the sole document state; this record does not modify its bytes.

Runtime acceptance also exposed a mixed table/prose selection lost before a
deletion key reached the editor. The existing focus observer synchronized only
collapsed native ranges. Extend the same snapshot guard to unchanged nonempty
ranges: canonical selection must still match the focus-time selection, and both
native endpoints and collapsed state must remain unchanged. New same-task native
selections are preserved. Use public DOM position mapping without editing source
or history.

The implementation uses CodeMirror's public
[history effects](https://github.com/codemirror/commands/blob/main/src/history.ts)
and selection transactions; it does not modify dependency code.

## Validation

Core cases exercise real key bindings, Unicode continuation, forward/reverse
selections, whole/partial styles and links, two-step undo/redo, fresh input after
redo, multiple selections, literal Source mode, read-only state and composition.
Safe empty-comment separators and adjacent equivalent inline runs are normalized
only in semantic test assertions; text, formatting and target ownership remain
checked. Browser/native cases additionally change modes while replaying history.

An independent comparison with unmodified CodeMirror history confirms that undo
after redo and fresh input restores a collapsed caret on the second cycle. The
first cycle restores the original selected range; both cycles restore exact
source. Tests preserve this distinction instead of requiring the second cycle
to select the original text again.

Final formatting, build, lint and all 2140 unit tests in 71 files pass. Chromium
passes 37 focused and 770 full cases; Edge 155 WebView passes 82 full cases,
including DOCX export. Both fresh-process recovery phases pass. Fixed frontend
and native hashes remain consistent across runs, and owned test processes exit.

The isolated production browser benchmark passes existing thresholds: mixed
1 MiB/10 MiB input-to-paint P95 is 100.1/133.6 ms and full outline readiness is
221.3/2096.5 ms. It observes 59 long tasks totalling 5441 ms, with the longest
198 ms. These measurements do not establish native or same-hardware Typora
performance parity. Early failures and scope corrections are retained in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md). Visual parity,
system IME acceptance and whole-app performance parity remain separate work.
