# 0051: Inline selection input boundaries

Status: Accepted

Date: 2026-10-14 (accepted 2026-10-15)

## Context

Balanced deletion places its caret at the retained left fragment's content edge.
Typing then inherits the original selection's styles and link target. At an
inline boundary, that edge can be inside an earlier link or code span, or before
a visible space. Replacing ordinary text can therefore extend a neighbouring
link, move a word separator or change a code span's trailing space.

## Decision

Add an input placement mode to the existing selection-edit pipeline. Each
selection resolves its position independently in ordinary prose, scratch table
cells and structural fragments. Use the deletion boundary for ordinary input and
whole-label replacements. Keep the retained content edge when a partial link
label or partial code body owns the insertion. After a closed code span, input
belongs outside that span even when the surrounding text is a link label.

Typing continues to restore the original selection's style and link target.
Existing deletion and paste placement modes keep their current behavior. The
source remains canonical; the operation and subsequent typing have separate undo
steps. All lookup uses the existing bounded parsing and local edit paths.

Focus synchronization also snapshots the canonical selection and native range at
the focus event. Refresh an unchanged stale collapsed range even when its source
position is nonzero. Retain new native ranges and model selections established
after focus, and keep the existing protection for a missing/start fallback.
Composition, document content and undo remain untouched by focus repair.

## Validation

An independent baseline reproduced 16 failures across four inline boundaries,
forward/reverse selection and ASCII/Unicode input. Core regressions additionally
cover nested code/link/style combinations and multiple selections with different
link contexts. Assertions preserve visible whitespace, code payload, link
ownership, main selection and exact source/selection restoration on undo. Existing
safe empty-comment separators and semantically equivalent style splitting remain
part of the canonical formatting contract.

Final formatting, build, lint and all 2076 unit cases in 70 files passed. The
fixed frontend passed all 750 Chromium cases, and the matching native Edge
WebView build passed all 81 workflows, including actual DOCX export. Both
fresh-process recovery phases passed; frontend and executable hashes remained
unchanged. The isolated production benchmark reported no existing threshold
breaches (10 MiB input-to-paint P95: 134.7 ms; full outline: 2267.2 ms; longest
task: 191 ms).

The first full browser run recorded one existing caret assertion failure.
Follow-up tests exposed an unchanged nonzero native range during refocus, while
retaining same-task new collapsed selections and select-all. The full final run
passed with those additional checks. Early failures and the limits of causal
diagnosis are retained in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md). This change does
not establish visual parity, system IME acceptance or whole-app performance parity.
