# 0123: Adjust selected heading levels independently

Status: Accepted

Date: 2026-11-05

## Context

Absolute H1–H6 conversion cannot retain the hierarchy of a selection with different heading depths. Reorganization needs relative changes while retaining intervening prose and source structure.

## Decision

Add promoteHeading and demoteHeading to the existing parsed Markdown transaction planner. Move H3 to H2 or H2 to H3, saturating at H1/H6. Change only selected headings, deduplicate targets, and retain containers, protected syntax, selection direction/main range and an isolated undo step. No implicit changes to descendants outside the selection. Setext and tab-separated ATX reuse ADR 0121; absolute command semantics remain unchanged.

Expose both actions through the paragraph menu and command search, using Ctrl/Command+= and Ctrl/Command+-. Derive bounded contextual availability without forcing parsing; unknown large ranges remain available and the complete planner is authoritative. Disabled reasons preserve useful command selection in ordinary lists. Relative keyboard shortcuts invoke editor transactions directly, so stale toolbar feedback cannot discard a key immediately after paste. A layout-updated busy ref and core readonly/composition guards remain authoritative.

The [Typora shortcut reference](https://support.typora.io/Shortcut-Keys/) establishes the command/key pairs; the [bulk heading discussion](https://github.com/typora/typora-issues/issues/2037) describes restructuring needs. Current Typora endpoint/bulk runtime behavior was not observed, so the explicit MDEditor contract above is not a claim of identical runtime semantics.

## Evidence and limits

3830 units, 63 related browser cases including 26 new, default-feature Release, 62 actual BOM/CRLF saved snapshots and all 1649 Chromium cases pass. Reproduced list-selection and stale-toolbar keyboard failures were fixed. Legacy query/count expectations were explicitly migrated with remaining assertions preserved. Earlier failed and interrupted runs, the native immediate port-release failure and a QA process-scope incident remain recorded. No new performance, physical IME, system clipboard or full-parity claim. See the [review](../RELATIVE_HEADING_REVIEW_2026-11-05.md).
