# 0103: Complete the document-search keyboard path

Status: Accepted

Date: 2026-10-29

## Context

The document search panel can already find and replace with case, whole-word and regular-expression options. Repeating Ctrl/Command F from the editor while it is open only sets an already-true state, leaving keyboard focus in the document. There is no direct replace shortcut or command, Enter in the replacement field does nothing, and Escape only closes from the find field. A composing Ctrl F can also reach the editor's fallback keymap after the application handler returns.

[Typora's official search documentation](https://support.typora.io/Search/) provides Ctrl/Command F for find and Ctrl/Command H for replace. The field-focus behavior here is an explicit MDEditor interaction decision; the documentation does not establish every focus detail.

## Decision

Use a separate field-focus request for each open/reopen action. After the panel mounts, focus and select the requested field, cancelling a pending animation frame when the request is replaced or the panel closes. Preserve query, replacement and match options.

Handle unmodified Ctrl/Command F and H within the document editor and search panel, excluding open dialogs. Keep the existing composition guard; stop composing search shortcuts before they reach editor fallback keymaps without cancelling native input. Provide the same replace entry in the command palette. Keep the titlebar button's open/close behavior, returning focus to the editor on close.

Handle Escape throughout the search panel. Enter in find retains next/previous behavior; ordinary Enter in replacement performs the existing replace-current operation, respecting read-only state. Button Enter retains native button activation. The matching, replacement, source model and undo algorithms remain unchanged.

## Verification

Run identical browser cases against the previous frozen build and candidate. Cover repeated find, direct replace, field switching, retained values/options, Enter, Escape, one-step undo/redo, all layouts, composition/229 boundaries and unrelated writing dialogs. Require project checks, focused and full browser regressions and a default Release, followed by public keyboard flows in its actual WebView and visual inspection including a narrow viewport. Keep synthetic input distinct from physical IME and operating-system clipboard acceptance. The whole Typora goal remains active.

## Outcome

The same eighteen browser cases changed from thirteen failures/five passes to eighteen passes. Project checks (3306 units), 90 focused and 1384 full browser cases, default Release and three actual WebView layout flows passed. See [the review](../DOCUMENT_SEARCH_KEYBOARD_REVIEW_2026-10-29.md) for visual evidence, source/undo checks and acceptance limits. The whole goal remains active.
