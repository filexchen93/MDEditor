# 0098: Explain unavailable commands without changing availability

Status: Accepted

Date: 2026-10-29

## Context

Command search keeps unavailable actions visible, but a disabled result did not explain whether the document was readonly, the environment lacked desktop capabilities, the file needed saving, or the cursor was outside the required structure. Searching successfully could still leave the writer without a next step.

## Decision

Add optional explanatory metadata to an application command. Decorate existing command definitions with a reason derived from the same recovery, busy, document and adapter state already used by those definitions. The reason helper does not decide availability or invoke commands. Keep the original disabled predicates and callbacks unchanged, including readonly navigation and Save As behavior.

Prioritize recovery and busy states before secondary causes, then explain readonly write protection, desktop/PDF capability requirements, unsaved file operations, empty-document standby, history state and structural context. Give a concrete next step where one exists. An available command has no disabled explanation.

Display the explanation beneath each disabled result and include it in the accessible description alongside any shortcut. Keep the accessible name stable. A single unavailable match exposes its reason through a status message; multiple unavailable matches point to their item explanations. No matches remains a distinct state. Retain disabled-option skipping, IME guards, query focus and existing command execution checks.

Use existing theme text colors at readable opacity. Wrap explanations within the result row while keeping the popup scrollable. Do not add settings, persist palette state, modify editing transactions, or change source text, file metadata and I/O.

## Verification

Compare original and decorated command-definition token streams and the palette execution function. Verify explanation precedence, readonly navigation/Save As preservation, desktop requirements and context instructions through unit tests. Run identical final browser tests against the prior frozen build and the candidate, covering disabled state, explanation, non-execution, available-state recovery, preserved source/selection/history and narrow layouts.

Acceptance requires complete project checks, focused/full browser regressions, default Release, inspected screenshots and actual-WebView context/unsaved/readonly checks with unchanged task files. Interrupted processes and preparation errors remain separate evidence. Physical IME, screen readers and cross-application clipboard behavior remain outside these checks. Accepted after 3273 units, 113 focused and 1348 full browser cases, default Release, inspected screenshots and three actual-WebView scenarios. See [the review](../COMMAND_AVAILABILITY_REVIEW_2026-10-29.md) for the interrupted run, source fidelity and acceptance limits. The whole Typora goal remains active.
