# 0121: Preserve parsed heading and container structure

Status: Accepted for heading conversions; selection-redo timing investigation remains open

Date: 2026-11-04

## Context

The existing paragraph and H1–H6 commands rewrite raw physical-line prefixes. They move headings outside quotes/lists, fail to remove Setext underlines and can damage literal blocks.

## Decision

Delegate these commands to a parsed heading transaction planner. Deduplicate heading targets; preserve outer container prefixes and source selection direction. Keep Setext syntax for H1/H2, remove its underline for paragraphs, and fold its body into an ATX heading for H3–H6, preserving parsed hard breaks as br elements. Keep literal and structural blocks outside the editable heading scope. The host's tab-separated ATX gap is handled only within parsed prose, normalizing the separator when a level is set. Preserve the existing command surface and canonical Markdown/history path.

## Evidence and limits

18 new and 169 related browser cases, default Release and nine native layout/heading cases with 36 complete BOM/CRLF saved states passed. See the [review](../HEADING_FORMAT_REVIEW_2026-11-04.md). The first full unit run exposed one existing selection-redo failure; a targeted 64-case run and the unchanged full 3671-case rerun passed. Its cause remains open. No existing test assertion was changed. Full browser/performance gates were not rerun. Relative heading-level commands, physical input and full Typora parity remain outside this accepted increment until independently implemented and verified.
