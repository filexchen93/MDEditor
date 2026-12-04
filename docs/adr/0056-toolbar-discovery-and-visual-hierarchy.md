# 0056: Toolbar discovery and visual hierarchy

Status: Accepted (2026-10-15)

## Context

A fresh screenshot audit finds a visually heavy row of bordered commands,
repeated borders inside menus, and a transient wrapped More disclosure while
resizing. Searching the Chinese function name 无序列表 returns no result even
though the toolbar provides that command under 项目列表.

## Decision

Use transparent default borders/backgrounds for format buttons. Keep hover,
keyboard focus, active and mixed-format feedback, and retain visible borders
around the paragraph and More disclosures. Fix their flex basis and prevent More
text wrapping. Start with the fixed controls, then measure available space for
quick commands.

Build palette format entries from the shared toolbar metadata, including titles,
groups, aliases and existing shortcut hints. Recognize numeric/H-style heading
aliases and common task-list names. Search shortcut text too. Preserve the
command label as its accessible name and put its shortcut in an accessible
description. Keep existing command eligibility, execution, selection and undo.

## Validation

The [current audit](../TOOLBAR_USABILITY_AUDIT_2026-10-15.md) contains inspected
before/after screenshots at 1280, 360 and 320 pixels, plus dark active-format
feedback. It uses only captures from this audit run. The in-app Browser is
unavailable; the user explicitly approves Playwright/Chromium fallback.

Twelve unit cases cover Chinese names, aliases, shortcuts and command identity.
All 2263 unit cases, formatting, build and lint pass. Forty-nine browser workflows
cover search execution/undo, narrow layout, focus return, format feedback and
automated accessibility. Three native WebView workflows pass after explicitly
selecting the main window. The initial native run fails while the driver reports
Tauri core.invoke unavailable; no product fix or proven root cause is claimed.

The full fixed-build Chromium run passes all 802 cases (8.9 minutes), including
the existing menu-flow updates from ADR 0055. Final formatting/lint checks pass.
Browser results and artifact identities are tracked in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md). This does not
claim physical IME, full assistive-technology conformance or complete Typora parity.
