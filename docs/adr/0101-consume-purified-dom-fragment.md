# 0101: Consume the purified fragment with legacy content compatibility

Status: Rejected

Date: 2026-10-29

## Context

After sharing the checked template for renderer postprocessing, the helper still receives a serialized string from DOMPurify and parses it into that template. DOMPurify can return the already purified fragment directly, avoiding this serialization and reparse for normal Markdown output.

In the installed DOMPurify version, DOM-return mode removes an entire customized built-in element when stripping its `is` attribute. The string route retains its content. A direct mode switch would therefore lose some previously retained derived content. Twenty-one raw HTML probes identify this difference and verify the compatibility route.

## Decision

Do not adopt this candidate. Functional tests passed, but the sequential ABBA median difference was only about 1.4%; the final old run nearly matched both candidate runs, and sampled memory did not consistently improve. The compatibility branch and second full sanitizer pass for is inputs add complexity without demonstrated user-experience benefit.

Restore the exact accepted stage108 source, frontend and Release. Retain the experiment, compatibility probes, initial preparation failure and restoration proof. The current product keeps stage108's checked-template implementation.

## Evidence

The candidate passed 3273 units, 116 focused and 1368 complete browser cases, default Release and twelve exact-source/rich-HTML copy proofs. These checks establish functionality, not a sufficient performance benefit. The restored 344 source/config/test inputs, 162 frontend files and Release match accepted stage108 exactly, and its current-state verifier passes. See [the experiment review](../PURIFIED_FRAGMENT_REVIEW_2026-10-29.md). The whole Typora goal remains active.
