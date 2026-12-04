# 0106: Build complete KaTeX preview DOM in one browser fragment

Status: Accepted (complete-output batch construction; workload latency remains open)

Date: 2026-10-30

## Context

Six CPU profiles on the accepted stage113 default Release locate substantial long-formula switch cost in individual MathML DOM construction. KaTeX character combination also contributes. Profiling does not establish unprofiled application latency.

## Decision

Use KaTeX's public `renderToString` with the existing safety options and complete `htmlAndMathml` output, then parse its generated markup into an owner-document template and replace the preview content with that fragment. Retain the original public DOM renderer if generated markup contains CR, NUL or unpaired surrogates, preserving source annotations and generated special characters. Input-only screening is insufficient because ASCII `char` commands generate such characters.

Keep the original error, abort and source-editing behavior. Do not truncate formulas, remove MathML, add caches or workers, or modify parsing, source, history, save points, dependency versions or file I/O. The exceptional path performs string rendering before the original renderer and can cost more; no universal latency guarantee is claimed.

## Required evidence

Compare complete output against the unchanged KaTeX DOM API, including text, element namespaces, attributes, full source annotations, SVG, unsafe input and errors. Allow only CSS serialization, redundant matching namespace declarations and omitted empty classes. Check equality inside the page before protocol serialization. Preserve all existing assertions and record first-candidate failures.

Require project checks, related and complete browser regression, default Release and a pinned unprofiled native old/new/new/old comparison with exact selected source, complete annotation, canonical source and real BOM/CRLF save bytes. Keep first render separate from subsequent renders; do not infer physical input P95 or universal latency from this small corpus. Inspect native images and audit owned processes and ports before sealing evidence. Whole Typora parity remains active.

## Result

Final gates passed 3349 units, 81 related and 1419 complete browser cases plus default Release. The same generated-character tests detect four failures in the discarded input-only guard. The corrected output guard retains complete MathML and HTML, including exceptional generated text. A pinned native ABBA completed 24 public-control switches with exact selection, annotation, source and real save-byte checks; first and subsequent cycles are reported separately in [the review](../KATEX_DOM_REVIEW_2026-10-30.md). Four native images were inspected and owned-process/port audit passed. No universal latency, physical input, memory or whole-parity claim is made.
