# 0100: Reuse the sanitized DOM for renderer postprocessing

Status: Accepted

Date: 2026-10-29

## Context

The shared safe Markdown renderer sanitizes generated HTML and applies URL, named-target, image, checkbox and table-attribute checks in a template. Code highlighting, preview source mapping or consecutive-space preservation then serializes that checked template and reparses the entire result in another template. Large rich clipboard operations retain substantial synchronous work after the earlier complete-selection optimization.

## Decision

Extract a private sanitizer helper returning the fully checked template. Keep the public string-returning sanitizer API unchanged. Let the shared renderer apply its existing trusted DOM postprocessing directly to that template and serialize once at the return boundary.

Keep DOMPurify options, all safety transformations and all postprocessing code unchanged. Preserve rich output, source limits and the final sanitizer for partial semantic fragments. The helper is private to the Markdown renderer; callers cannot bypass its sanitization or introduce a new mutable document state. Canonical Markdown and file operations remain unchanged.

## Verification

Run the identical new rich copy/cut cases in all three layouts against the prior frozen build and candidate. Compare complete rich HTML and all fidelity/security fields independently. Confirm sanitizer policy and postprocessing bodies byte for byte, and restrict the legacy test migration to one stronger allocation counter assertion from two template parses to one.

Require project checks, focused and complete browser regressions and a default Release. Compare old and new default Release binaries in four sequential ABBA processes using the same fixed 1 MiB document, fresh WebView profiles, natural idle, public clipboard events and sampled process-private bytes. Preserve exact source, rich HTML and disk hashes. Report observed event durations and sampling boundaries without claiming universal latency, true memory peaks, absence of leaks or physical/system clipboard acceptance. The overall Typora goal remains active.

Accepted after 3273 units, 108 focused and 1360 complete browser cases, default Release and twelve actual-WebView copy proofs. See [the review](../SAFE_DOM_REUSE_REVIEW_2026-10-29.md).
