# 0116: Measured source scroll ranges

Date: 2026-11-01; acceptance continued 2026-11-04.

Status: accepted for the recorded browser and default Release native scenarios.

## Context

Mode changes resize the source editor before its queued measurement can run. A cached end position can therefore become an interior position after wrapping. Multiline Markdown blocks also have unequal source line heights, so logical line fractions cannot reliably match rendered block fractions.

## Decision

Request current CodeMirror measurement before reading layout during anchor restoration. Realize long-line targets against visibleRanges, then use measured block geometry. Extend SourceScrollAnchor with optional exclusive endLine and project the source range using its measured height. Keep the existing no-argument getter and single-line/edge semantics. Preview mapping carries the range in both directions. Scrolling changes neither canonical text nor selection.

## Evidence and consequences

The old frontend fails 11 of 15 new browser scenarios. The final candidate passes all 15, 206 related and 1564 complete browser scenarios; 3589 unit tests and production performance gates pass. Three new repeated 10 MiB cases require 60-second aggregate deadlines after one first-candidate final-copy timeout; individual geometry polls and tolerances remain unchanged. Native helper failure and corrected selection proof are preserved, rather than interpreting document line counts as caret positions.

See [the review](../SPLIT_ANCHOR_GEOMETRY_REVIEW_2026-11-01.md) for fixed inputs, native outcomes, retained failures and limits. This decision does not establish whole-product Typora parity or physical-input latency.
