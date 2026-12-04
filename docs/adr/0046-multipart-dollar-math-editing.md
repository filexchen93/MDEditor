# 0046: Multipart dollar math editing

- Status: Accepted
- Date: 2026-10-13

## Context

Dollar formulas containing blank lines, headings, lists or indented text were
split into unrelated Markdown nodes. Preview could recognize a formula while
selection input, formatting, marker pairing and container projection treated
parts of its body as ordinary prose. This could add style or task markers and
lose literal characters during an edit.

## Decision

Use a bounded Lezer block extension to keep a complete multiline dollar formula
in one Paragraph or Task node. MathMark and MathText retain raw body characters;
outer quote/list markers and a task's existing TaskMarker retain their identity.
Derive continuation indentation from the parsed container path and include
indentation before a list marker in source transport. Multiline formula input
reuses the parsed closing line's valid outer prefix; single-line formulas retain
their existing continuation path without copying task markup into a new line.
The existing literal editing, math protection and preview projection therefore
read the same block. Enable the extension only when blockMath is enabled, in
both the live editor and the separate outline parser.

Recognize only a matching closing line inside the same outer container, within
32768 source characters. Code, escaped delimiters, incomplete formulas and
larger candidates retain ordinary Markdown parsing. Do not consume an unrelated
following container to complete a formula. This is still a bounded contract;
arbitrarily large formula bodies require a separate future design.

Bind the current parser input through the public synchronous parse wrapper.
When a changed closing line can complete an earlier cached opener, invalidate
only the dollar-bearing tail of preceding fragments, within the same bound,
using the public TreeFragment API. Preserve the remaining fragments. This also
updates recognition after removal, undo and redo without reparsing a whole
document on every keystroke. Read line chunks directly where supported.

Markdown remains canonical. Do not rewrite the document, introduce a stored AST
or change file encoding/save behavior. The parser dependencies already present
in the lockfile are now explicit editor-core dependencies.

## Verification status

The baseline reproduced 98 failures in 147 editing cases. The expanded suite
has 242 cases covering forward/reverse selections, typing, paste, marker input,
deletion, line/paragraph breaks, exact history, task identity, literal body
projection, feature disabling, code/escaped/incomplete fences, container exits,
the size bound and distant closing-line input/undo/redo in ten layouts. A separate
prefix baseline reproduced four failures around quote indentation and tabs.

Final format, build, lint and all 1671 unit tests pass. All 603 Chromium tests,
66 Edge WebView tests and two new-process recovery stages pass on the same frozen
frontend, with matching artifact hashes before and after. Thirteen added browser
flows and dedicated native formula/toolbar flows verify actual source, selections,
continued input and undo. Native keyboard/clipboard helpers dispatch WebView DOM
events; they do not establish physical keyboard or OS IME acceptance.

The production browser benchmark passes existing budgets: the 10 MiB mixed corpus
has dispatch-to-paint P95 133.6 ms and complete-outline readiness 2275.4 ms.
This is a local dirty-worktree result, not a release or native performance claim.
Evidence and intermediate failures are recorded in the implementation ledger.
No new design audit screenshots or full Typora parity are claimed.
