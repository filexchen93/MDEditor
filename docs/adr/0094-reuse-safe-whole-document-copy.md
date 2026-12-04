# 0094: Reuse safe whole-document clipboard rendering

Status: Accepted

Date: 2026-10-28

Supersedes the second, final sanitization requirement in [0032](0032-semantic-selection-clipboard.md) only for ordinary copy/cut of a complete document. Partial semantic fragments retain that requirement.

## Context

The shared Markdown renderer returns sanitized HTML. Complete selection fragments call that renderer, but the ordinary clipboard writer sanitizes their output again. This repeats allocation of large temporary DOM trees. The stage102 Release memory experiment observed high water marks during public whole-document copy validation; that observation alone did not establish a cause or a leak. Final old-code controls retain valid named targets and links; repeated namespacing is not a demonstrated user-visible defect.

The unchanged source-length guard, exact-source payload, rich recipient support, Markdown plain preference, cut history and untrusted-input protection remain requirements. Removing rich output or weakening the shared sanitizer is not an acceptable memory optimization.

## Decision

After existing empty/multiple-selection, clipboard-data and source-length checks, recognize a selection from zero through the document's full UTF-16 length. Render that source once with the existing safe renderer, current Markdown profile and browser window, then trim the resulting HTML as the previous complete-fragment builder did. Send this safe output directly as text/html. The named-property prefix is applied once, consistent with shared rendered output; internal links must still resolve to their sanitized targets.

For all partial selections, keep semantic fragment construction and its final sanitizer. Preserve the existing source-render fallback when fragment construction is unavailable. Do not change explicit Markdown/HTML copy commands, rich import, sanitizer policy, partial-fragment trust boundaries or the 2,097,152-source-unit limit.

Both ordinary copy and cut use the existing writer. Copy dispatches no document transaction; cut keeps its existing deletion and undo route. Plain and own-Markdown MIME payloads keep their existing exact-source and preference semantics. This does not introduce an HTML or DOM source of truth.

## Verification

Use the same browser tests against old and new code. Cover all three layouts and both plain preferences, safe links/HTML, tasks, tables, math, named targets, highlighted code, cut/undo and partial safety. A synchronous public DOM-template work counter detects repeated full-output processing without relying on wall-clock test thresholds. It is not a substitute for security and fidelity assertions.

Compare immutable old and new default Release binaries in independent A–B–B–A processes using the same read-only generated 1MiB corpus, fresh WebView profiles, natural idle, public clipboard events, exact-source hashes and sampled process-private bytes. Distinguish event-handler duration, validation allocations, DOM/JS counters and sampled maxima. Small repeated samples cannot establish universal latency, true peaks, absence of leaks or physical/system clipboard acceptance.

The functional checks and evidence review are recorded in [the whole-document copy review](../WHOLE_DOCUMENT_COPY_REVIEW_2026-10-28.md). The broader Typora goal, remaining copy cost and other performance/input/output follow-ups remain open.
