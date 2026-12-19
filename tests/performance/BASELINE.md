# Performance baseline

This baseline defines reproducible inputs, budgets, and measurement commands for
the editor core, progressive-rendering layer, and native application diagnostics.

## Reference environment

- OS: Windows 11, x64 (primary target)
- Node.js: 24.x
- CPU, memory, and power mode: record on the machine producing an accepted
  benchmark result (plugged in, normal balanced profile)
- Build mode: production unless the test explicitly says otherwise

## Fixed corpora

- 1 MiB generated Markdown: mixed Chinese/English prose, emphasis, links, inline
  code and task lists
- 10 MiB generated Markdown: the same deterministic pattern
- 1 MiB / 10 MiB mixed corpora: Chinese/English prose, emoji, nested emphasis,
  GFM tables, TypeScript and Mermaid fences, callouts, tasks, shared image
  references, KaTeX/Mermaid rendering and safe HTML
- 1 MiB long-line corpus with wrapping disabled
- 1,000-image viewport corpus using blocked image URLs (widgets render without
  network access)

## Browser benchmark commands

Run `pnpm benchmark`. The browser harness records open-to-editable time,
source-to-hybrid activation, complete-outline readiness and item count,
dispatch-to-paint P50/P95, long-task count and duration, long-line opening, and
image-widget counts before and after a viewport change. It fails when the
documented budgets are exceeded. Results are only comparable when the device,
OS, power mode, build mode, revision and corpus hash are reported. The report
marks a dirty worktree explicitly; a release result requires a clean source
snapshot.

For release validation, run `pnpm benchmark:release`. It bundles the same
editor harness with Vite's production build and serves the resulting files to
headless Chromium. Both reports include synchronous dispatch and post-dispatch
paint-wait P95 diagnostics alongside the total.

## Budgets

| Measurement                                       |          Budget |
| ------------------------------------------------- | --------------: |
| 1 MiB open-to-editable                            |     <= 3,000 ms |
| 10 MiB open-to-editable                           |    <= 10,000 ms |
| 1 MiB dispatch-to-paint P95                       |       <= 250 ms |
| 10 MiB dispatch-to-paint P95                      |       <= 500 ms |
| 1 MiB complete outline ready                      |     <= 3,000 ms |
| 10 MiB complete outline ready                     |    <= 10,000 ms |
| 1 MiB long-line open-to-editable                  |     <= 4,000 ms |
| Visible image widgets at either measured viewport | <= 100 of 1,000 |

Long tasks are reported rather than gated because browser startup, CPU power
state and headless scheduling can dominate individual entries. Any accepted
release benchmark must still explain a new longest task above 500 ms.

## Native application diagnostics

After `pnpm build:native-test`, run `pnpm benchmark:native`. This WebDriver
workflow launches the built Tauri application with an isolated test-data
directory and WebView profile, opens a 10 MiB startup document plus eight 1 MiB
documents, measures tab switches, runs concurrent 1 MiB saves alongside native
workspace search, verifies saved bytes and original corpus hashes, and checks
that editor instance counts return from 9 to 1 when tabs close.

Set `MDEDITOR_NATIVE_PERF_TYPING=1` to run `native-typing.spec.mjs` for
10 MiB source/hybrid input-and-undo latency diagnostics (note that synthetic
WebDriver DOM input does not measure physical keyboard latency or OS IME).
Optional overrides `MDEDITOR_NATIVE_PERF_BINARY`, `MDEDITOR_NATIVE_PERF_LABEL`,
and `MDEDITOR_NATIVE_PERF_BUILD` allow paired before/after comparisons against a
fixed executable.
