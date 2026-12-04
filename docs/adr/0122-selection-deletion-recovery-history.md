# 0122: Preserve deletion result history and typing context on recovery

Status: Accepted for reproduced recovery failures; historical timing attribution remains unproven

Date: 2026-11-05

## Context

A transient parser-unavailable result can decline semantic selection input and transfer deletion to the existing balanced fallback. The fallback did not preserve its actual caret in history or its next-input styles. An undo/redo could restore nonempty ranges or place later input outside its retained link.

## Decision

Share deletion dispatch between both paths. Record the actual transaction selection, retain reversible typing intents, use the input deletion boundary, and preserve a surviving link-label position. Read the result from the transaction so state/dispatch snapshot callers retain the same behavior. Keep parser budgets and existing edit planners; do not alter existing assertions or timeout settings.

## Evidence and limits

Initial recovery checks: 44 failures and 12 passes. Final 80 recovery cases and 32 actual single-parser-fault injections pass; 3751 full units, 6 new and 183 related browser cases, default Release and 54 candidate native saved states pass. The unchanged old binary has 18 native control saved states. Native runs do not inject parser faults. The compatibility failure, new split-layout expectation correction and log-decoder correction remain in the [review](../DELETION_RECOVERY_REVIEW_2026-11-05.md). The earlier spontaneous failure had no branch trace, so its unique timing cause is not proven. Full browser/performance, physical input and whole Typora parity remain open.
