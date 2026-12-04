# 0055: Toolbar menu focus dismissal

Status: Accepted (2026-10-15)

## Context

Toolbar disclosures close on outside pointer input, but remain open when keyboard
focus leaves. Paragraph choices and table structure tools can therefore obscure
the writing area after the user has moved to another control.

## Decision

Close each toolbar disclosure when its next focus target is outside that
disclosure. Keep it open when focus moves among its own controls. Apply the same
rule to the nested table disclosure, so leaving the table submenu can close that
submenu while the outer More menu stays open.

Use the existing focus event and native details state. Do not intercept Tab,
redirect focus, change document selection or add document transactions. Preserve
the existing arrow navigation, Escape hierarchy and pointer editing behavior.

## Validation

Browser tests cover horizontal-arrow departure, forward Tab navigation within
and out of paragraph choices, More-menu departure, and reverse Tab navigation
from the nested table menu. Existing toolbar selection restoration, formatting
and automated accessibility flows remain in the regression scope.

The embedded WebView driver dispatches synthetic Tab events without browser
default focus navigation. Native coverage therefore checks arrow handling and
explicit focus transfer, then selection continuation and undo. It does not claim
physical system Tab or IME verification.

Results and intermediate failures are tracked in the
[implementation ledger](../TYPORA_EXPERIENCE_IMPLEMENTATION.md).

Formatting, build, lint and all 2251 unit tests pass. The full Chromium run
passes 798 of 800 cases; the two failures used menu controls after focus had
already returned to the editor. Reopen those menus in the test flows and retain
all source/history assertions; both cases then pass on the unchanged build.
The four new dismissal cases and existing responsive-focus cases pass in the
full run. Two focused native WebView workflows pass. No additional full native,
restart or performance run is claimed for this UI event change.

Fresh visual auditing still requires the user's browser choice. This functional
acceptance does not establish visual parity with Typora.
