# 0050: Toolbar focus and selection input

Status: Accepted

Date: 2026-10-14

## Context

Responsive toolbar controls previously used their rendered positions as focus
identity. Resizing could leave the focused More disclosure outside the toolbar's
single Tab stop. Moving a quick action into overflow also needs a stable fallback.
Writers need to leave a menu and continue at their original selection or active
preview cell without changing Markdown or undo history.

The selection-return flow exposed two independent input defects: balanced
deletion trimmed a visible space before the selected text, and input style
inheritance read a stale syntax tree after parsing had advanced its context.

## Decision

- Track toolbar focus by control identity. Keep exactly one enabled toolbar Tab
  stop, retain More across width changes, and transfer disappearing quick actions
  to More. Arrow keys, Home and End navigate enabled rendered controls.
- Prevent disabled disclosures from taking pointer focus. Exclude actions inside
  closed nested disclosures from menu navigation.
- Escape closes the current disclosure and returns to its summary. Escape from
  the toolbar after menus close invokes the editor's existing focus API, restoring
  the model selection or active preview cell without changing the document.
- Balanced selection deletion retains visible spaces and tabs immediately before
  the selection. Syntax-only whitespace in link destinations and titles continues
  to be removed. Paragraph joins keep their existing whitespace behavior.
- Selection input reads inherited styles from the tree returned by bounded
  `ensureSyntaxTree`, because advancing the parsing context does not publish that
  tree into the state's cached language field. Keep the existing 50 ms budget.

Markdown remains the sole document state. Source mode, read-only protection,
selection direction, container identity and undo remain part of the contract.

## Acceptance

Completed checks cover responsive focus, disabled pointer behavior, staged Escape,
forward/reverse selections in source and hybrid modes, active preview cells,
Unicode replacement and undo. Core regressions independently verify visible
whitespace and style inheritance when the cached tree is incomplete.

Formatting, build and lint passed. The full unit suite passed 2042 cases in 70
files; the fixed production frontend passed 736 Chromium cases. The final native
Edge WebView run passed all 80 cases, including actual DOCX export, and both
fresh-process recovery phases passed. Frontend and executable hashes remained
unchanged through acceptance. The isolated production benchmark reported no
existing threshold breaches (10 MiB input-to-paint P95: 133.9 ms; full outline:
2320.6 ms; longest task: 204 ms).

The initial native run recorded one composition timeout and one missing-reference
DOCX skip. Its composition test now explicitly creates a hidden table and scopes
cell operations to the active document, retaining source, input identity and undo
assertions. Logs and the limits of the diagnosis are recorded in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).

This decision does not establish visual parity, system IME acceptance or whole-app
performance parity with Typora. Those remain tracked in the implementation plan.
