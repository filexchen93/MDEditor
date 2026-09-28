# M6 Windows display and keyboard acceptance

> Retired first-release checklist, 2026-09-28. The maintainer closed 0.1.0 delivery and decided not to finish the remaining manual acceptance work. This file preserves the original procedure for history and optional targeted diagnosis. Its instructions are not current release blockers, and unchecked results are not considered passed. Current policy: [post-release plan](POST_RELEASE_PLAN.md).

Run this on the isolated, non-WebDriver application built by
`pnpm test:native:manual`. Browser automation already checks a 360 px Chromium
window with forced colors; this checklist covers Windows system behavior that
synthetic browser input cannot establish. Use only the launcher's temporary
fixture and data directory.

## Record the environment

- Application commit and build identity, Windows and WebView2 versions.
- Display resolution, scaling percentage and selected Windows contrast theme.
- Keyboard layout and whether navigation used a physical keyboard.
- The native window's approximate content width and height at each test point.

## Keyboard flow

1. Open the seeded Markdown document and switch between source and hybrid modes
   with the keyboard. Type a short sentence, undo and redo it, then verify that
   the status bar and saved source reflect one edit.
2. Use Tab and Shift+Tab to reach the File menu, Save, settings, export, tabs,
   toolbar and editor. In the formatting toolbar, use arrow keys, Home and End to
   change the focused command; activate a command with Enter and undo it once.
3. Open File, settings and export from their summaries. Reach the first and last
   control in each panel without a pointer, change a harmless option, close with
   Escape and verify focus returns to the summary.
4. Activate an inactive HTML, table or image preview with Enter and verify that
   its exact Markdown source becomes editable. Move the caret away and verify
   the preview returns without changing the saved text.

Pass when focus is always visible, no control traps the keyboard, and every
content action remains undoable through the canonical Markdown source.

## Contrast, scaling and narrow window

1. Enable one built-in Windows contrast theme. Reopen the app if Windows asks.
   Inspect title bar actions, menus, editor selection, active tab, toolbar focus,
   task checkboxes, warnings and preview focus. Text and focus must remain
   distinguishable from their backgrounds.
2. Set display scaling to 200% (or the highest available value at least 150%).
   Repeat the keyboard flow for settings, export and the editor. Record any
   clipped label or control.
3. Restore normal scaling, then resize the native window to its configured
   minimum width of 360 CSS pixels if the OS permits. Record the actual width.
   File, settings and export panels must remain inside the window. The title
   bar, formatting toolbar and writing body must not require horizontal
   scrolling; only the tab strip may scroll when many documents are open.
4. Return to normal contrast and scaling. Confirm that the document bytes and
   dirty state did not change from display-only operations.

Record pass/fail for each section, screenshots without private text for failures,
and any control that was unreachable or visually ambiguous in the isolated
`MANUAL_RESULT.md` created by `pnpm test:native:manual`. Run
`pnpm test:native:manual:verify` after the application closes. Add the dated
result and tested commit to `docs/M6_PROGRESS.md`; do not mark the M6 display
gate complete from the Chromium forced-colors check alone.
