# 0097: Keep command search editable while navigating results

Status: Accepted

Date: 2026-10-29

## Context

The command palette moved DOM focus from its search input to result buttons on ArrowDown. Further typing could not refine the query without returning to the input. Native search-input Escape behavior could also clear text instead of closing the palette, contrary to its visible keyboard hint.

## Decision

Use an editable combobox controlling a listbox. Maintain DOM focus on the input and expose the current option through `aria-activedescendant`. Initially select the first available result; Up/Down move among available results with wrapping. A query edit resets that choice to the first available result. Enter executes the current choice, and an empty or entirely disabled result set cannot execute. Ordinary Escape explicitly dismisses the palette and returns focus to the editor.

Keep disabled commands visible, expose their disabled state and omit them from keyboard selection. Keep result options out of the Tab sequence while preserving pointer activation. Scroll the selected result into view and mark it visibly in both themes. Preserve standard query editing keys and modified arrows. The existing `isComposing` / keyCode 229 guard precedes navigation, execution and dismissal.

This changes only palette-local navigation and accessibility semantics. Command availability, source transactions, history, persistence and security boundaries remain owned by their existing modules.

The [W3C combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) documents keeping DOM focus on the input with an active descendant, skipping popup descendants in the Tab sequence, and preserving standard text editing. It is a design reference, not evidence of screen-reader or full accessibility compliance in this application.

## Verification

Run the same final regression bytes against the prior frozen build and the new build. Cover continued typing after navigation, selected-command execution, disabled and empty results, first-Escape dismissal, source/hybrid selection and one-step undo, synthetic composing/229 keys, and visible results in narrow paper/dark layouts.

Migrate existing tests to the new combobox/option roles without removing source, undo, safety or availability assertions. Replace the prior result-DOM-focus expectation with input focus plus selected-option expectations. Preserve the original test preparation error and any missed-selector failures.

Acceptance requires complete project checks, focused and full browser regressions, a default-feature Release, visual inspection and a focused actual-WebView check. Physical IME, screen readers and cross-application clipboard behavior remain separate work. Accepted after 3225 units, 74 focused and 1341 full browser cases, default Release, five inspected screenshots and focused actual-WebView checks. See [the review](../COMMAND_SEARCH_REVIEW_2026-10-29.md) for source fidelity and acceptance limits. The overall Typora goal remains active.
