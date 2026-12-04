# 0110: Direct writing-view access and return to editing

Status: Accepted (view controls and selection continuity; physical input remains open)

Date: 2026-10-30

## Context

Focus and typewriter preferences already exist but their menu controls have no direct shortcuts or searchable commands. Menu toggles leave the menu/focus path open. Bare function-key search can also match explanatory command text instead of the exact chord.

## Decision

Share two view descriptors across F8/F9 matching, toolbar hints and state-aware commands. Route eligible editor/toolbar key events and commands through the existing preference buttons. Preserve composing input, processed keys, repeats, dialogs, text/history and preference persistence. Menu clicks close the disclosure and return to the original editor selection. Append commands to keep existing relative order. Recognize complete bare function-key queries separately from ordinary text search.

## Result

3480 unit cases, 144 related and 1497 full browser cases, default Release, six native body and two active-cell typing/save/undo cases passed. Native menu and narrow palette round trips passed; four images inspected and scoped process/port audit passed. The original and corrected visibility selector, identical final old UI controls and exact four-file reconstruction are retained in [the review](../WRITING_VIEWS_REVIEW_2026-10-30.md). Existing mode algorithms and all original assertions remain unchanged; four menu-reopen steps migrate three legacy scenarios to the new workflow. Physical input, historical clipboard failures and whole Typora parity remain open.
