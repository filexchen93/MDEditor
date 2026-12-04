# 0099: Preserve command identity through asynchronous state updates

Status: Accepted

Date: 2026-10-29

## Context

The command palette derived its active result by falling back to the first enabled command on every render. Finishing a save could enable an earlier result and silently replace the initial choice. An external file-open event could make a selected Save unavailable and replace it with another file action. The next Enter would use that replacement.

## Decision

Commit the first enabled command's ID when opening the palette or editing its query. Resolve subsequent renders against that ID without falling back to another command. An explicitly navigated choice follows the same rule. Newly available results do not acquire a new selection automatically.

If the chosen command becomes unavailable, omit the active descendant and selected option. Keep the palette open on Enter and display a status message asking for deliberate reselection. Down from no active result selects the first enabled command; Up selects the last. A query edit selects its first enabled match. Retain normal wrapping, disabled skipping, editable query focus, pointer execution and composition guards.

Availability predicates and execution callbacks remain owned by existing command definitions. This change does not persist palette state or modify document transactions, source encoding, history or file operations.

## Verification

Run identical new browser cases against the prior frozen build and the candidate. Exercise pending save completion with initial and explicit selection, newly enabled results, external opening of a decoder-readonly document, Enter blocking and recovery through Down, Up and query editing. Verify exact bare-CR source through the public copy path. Preserve all pre-existing test bodies and the execution function byte for byte.

Acceptance requires project checks, focused and complete browser regressions, a default Release, visual inspection and an actual-WebView simulated external-open event scenario using native authorized file reads with unchanged task-file bytes. The native event is simulated; OS drag/drop and multi-instance file forwarding are outside acceptance. CDP keyboard input and synthetic DataTransfer are separate from physical IME, screen-reader and operating-system clipboard acceptance. The overall Typora goal remains active.

Accepted after 3273 units, 119 focused and 1354 complete browser cases, default Release and two actual-WebView scenarios. See [the review](../COMMAND_SELECTION_REVIEW_2026-10-29.md).
