# Performance baseline

This baseline defines reproducible inputs, budgets, and reporting fields for the
source editor and M2 progressive-rendering layer.

## Reference device

- Captured: 2026-08-23
- OS: Windows 11, x64
- Node.js: 24.18.0
- CPU and memory: record on the machine producing an accepted benchmark result
- Power mode: plugged in, normal balanced profile
- Build mode: production unless the test explicitly says otherwise

## Fixed corpora

- 1 MiB generated Markdown: mixed Chinese/English prose, emphasis, links, inline code and task lists
- 10 MiB generated Markdown: the same deterministic pattern
- 1 MiB long-line corpus with wrapping disabled
- 1,000-image viewport corpus using blocked image URLs (widgets render without network access)

Run `pnpm benchmark`. The browser harness records open-to-editable time,
source-to-hybrid activation, complete-outline readiness and item count,
dispatch-to-paint P50/P95, long-task count and duration, long-line opening, and
image-widget counts before and after a viewport change. It fails when the
documented budgets are exceeded. Results are only comparable when the device,
OS, power mode, build mode, revision and corpus hash are reported.
The report marks a dirty worktree explicitly; a release result requires a clean
source snapshot.

For release validation, run `pnpm benchmark:release`. It bundles the same
editor harness with Vite's production build and serves the resulting files to
headless Chromium. The development harness uses a dedicated Vite cache and
scans only its own entry page, so other local release snapshots cannot supply
CodeMirror dependencies. Both reports include synchronous dispatch and
post-dispatch paint-wait P95 diagnostics alongside the existing total.

## M2/M3 budgets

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

## Latest local result

Captured 2026-08-25 on Windows 11, Intel Core i7-10510U, 8 logical CPUs,
Node.js 24.18.0, Vite development harness in headless Chromium, uncommitted
worktree.

| Corpus | SHA-256                                                            |     Open |  Hybrid | Outline ready | Outline items | Dispatch P50 | Dispatch P95 |
| ------ | ------------------------------------------------------------------ | -------: | ------: | ------------: | ------------: | -----------: | -----------: |
| 1 MiB  | `e33dad9ab292ecd9768f18fdc304b1df1fbadf2f669407087aa18ee9d40dab38` | 107.0 ms | 51.0 ms |      439.1 ms |         5,637 |      33.8 ms |      60.5 ms |
| 10 MiB | `abaf645896aa48eb0d1be689b351c6e42a8343a0b3ff7088ec3ccaa09b5e0b92` |  71.8 ms | 31.7 ms |    3,441.0 ms |        56,375 |     300.9 ms |     434.4 ms |

The 1 MiB long-line corpus opened in 121.5 ms. Both measured viewports mounted 9
of 1,000 image widgets. Fifty long tasks totalled 8,700 ms while parsing
and collecting the complete large outlines; incremental collection kept the
longest individual task to 319 ms. No budget was breached. These
development-harness numbers validate the gate and are not a substitute for a
production-build release benchmark.

## Outline parse isolation check

On 2026-09-24, with the full 10 MiB outline collected before edits, a separate
outline parse state kept the complete syntax tree out of the live editor. On a
Windows 11 i7-10510U host, three consecutive development-harness runs measured
10 MiB dispatch-to-paint P95 at 34.4, 35.2 and 34.6 ms. Three consecutive
production-build runs measured 34.4, 34.9 and 34.9 ms. All six runs had no budget
breaches and returned 56,375 outline items. These are local worktree results;
the final release commit still needs its own recorded run.

## Mixed-document outline optimization

Captured 2026-10-01 (Asia/Shanghai) on Windows 11, Intel Core i7-10510U,
8 logical CPUs, Node.js 24.18.0, production Vite harness in headless Chromium.
The report records revision `bbfa9eb` with a dirty worktree; this is local
implementation evidence, not a release-commit result. Power mode was not
independently recorded during this run.

The additional deterministic corpus contains Chinese/English prose, emoji,
nested emphasis, a GFM table, TypeScript and Mermaid fences, a callout, tasks,
shared image references, real KaTeX/Mermaid rendering and safe HTML. All four
preview types must mount successfully. Its outline count is checked against
the known headings, with the same 3,000/10,000 ms readiness budgets as the
original corpora.

The independent outline parse retains Markdown block decisions while skipping
inline markup and fenced-language parsing. Collection skips leaf blocks and
heading descendants; the live editor's highlighting and syntax tree remain
unchanged.

| Corpus       | SHA-256                                                            |     Open | Outline ready | Outline items | Dispatch P95 |
| ------------ | ------------------------------------------------------------------ | -------: | ------------: | ------------: | -----------: |
| 1 MiB prose  | `e33dad9ab292ecd9768f18fdc304b1df1fbadf2f669407087aa18ee9d40dab38` | 572.0 ms |      133.0 ms |         5,637 |      34.7 ms |
| 10 MiB prose | `abaf645896aa48eb0d1be689b351c6e42a8343a0b3ff7088ec3ccaa09b5e0b92` |  59.9 ms |    1,807.6 ms |        56,375 |      34.5 ms |
| 1 MiB mixed  | `d8a079f482f0560ff63385937a1a2797fe66e69e4782bd9cf38baf533a4d3b91` |  55.6 ms |      202.9 ms |         1,798 |      67.0 ms |
| 10 MiB mixed | `09c83e9fbe64693370313e6388cf8966acbedba944656a6c1fc50a04f8bbc287` |  56.9 ms |    2,294.4 ms |        17,985 |      67.4 ms |

The preceding mixed-corpus run measured 544.0/5,858.7 ms for outline readiness.
The 10 MiB measurement improved by about 61% without changing corpus hashes
or heading counts. The latest run recorded 32 long tasks (2,479 ms total,
246 ms longest), a 105.0 ms long-line open, and 9 image widgets in each measured
viewport. No budget was breached and no preview failed.
Reports are in local `test-results/experience-performance-final.log` and
`test-results/outline-performance-final.log`.

These are individual measurements with normal scheduling variance, not a
statistical comparison. The harness excludes the application shell, cold
process startup, multiple tabs, memory lifetime and simultaneous file I/O.

## Native application diagnostic

After `pnpm build:native-test`, run `pnpm benchmark:native`. This separate
WebDriver workflow launches the real Tauri application with a new test-data
directory and WebView profile. It reuses the exact mixed corpora, opens a
10 MiB startup document and eight additional 1 MiB documents, measures sixteen
tab switches, and samples the application/WebView descendant processes.
Two authorized 1 MiB saves run concurrently with native workspace search;
saved bytes and all original corpus hashes are verified. Editor instance
counts must return from 9 to 1 when the additional tabs close.

The pre-transport baseline run was performed after the project build/check ended,
on the reference i7-10510U with about 8 GB RAM, WebView2 154.0.0.0 and Node.js
24.18.0. It used the production frontend, Debug Rust and the WebDriver feature,
with a dirty `bbfa9eb` worktree. Power mode was not independently recorded.

| Measurement                                              |           Result |
| -------------------------------------------------------- | ---------------: |
| Process start to first editable observation, upper bound |         5,703 ms |
| Additional 1 MiB tab opening P95 (8 samples)             |         349.1 ms |
| Tab switch P50 / P95 (16 samples)                        |  45.0 / 355.8 ms |
| Two 1 MiB saves plus search, complete                    |         886.1 ms |
| Save submission to next paint                            |         454.6 ms |
| Synchronous payload preparation and submission           |         414.6 ms |
| Native invocation synchronous parts, A / B               | 147.5 / 153.2 ms |
| Payload preparation, A / B                               |   70.5 / 42.8 ms |
| Tab activation after requests were submitted, during I/O |          40.0 ms |

The last value excludes the preceding payload/submission work; quoting it
alone would hide the UI pause. Search found the one known target without
truncation, and the two saved files matched all expected bytes.

| Phase                          | Private bytes, process sum | Working set, process sum |
| ------------------------------ | -------------------------: | -----------------------: |
| 10 MiB document ready          |                  248.4 MiB |                485.4 MiB |
| Nine document tabs             |                  412.8 MiB |                651.1 MiB |
| After concurrent I/O           |                  480.4 MiB |                718.8 MiB |
| After eight tabs close         |                  482.4 MiB |                721.2 MiB |
| After ten further idle seconds |                  458.7 MiB |                698.5 MiB |

Seven application/WebView processes were sampled at each phase. Working-set
sums may double-count shared pages. No garbage collection was forced, so
remaining private memory does not by itself prove a leak. Startup is an
observation upper bound that includes WebDriver attachment delay; filesystem
caches were not cleared. These diagnostic samples have no application latency
gate yet and are not an exact cold-start, release-build or Typora comparison.

The report and verified screenshot are in
`test-results/native-performance/run-AWEl6O/`; the runner retains each isolated
run and its corpus manifest. `test-results/native-performance-final.log`
records the successful workflow. Earlier test-condition and memory-script
errors were corrected before this run; the project workflow checks remain a
separate suite.

## Compact Base64 native transport

Captured 2026-10-01 after all project, browser, native, and cross-process restart
checks ended. This run used the same host, WebView2 154, production frontend,
Debug Rust/WebDriver feature, dirty revision, and nine corpus sizes/hashes as
the preceding diagnostic. Both saves still matched every expected byte, and
all original fixture hashes were unchanged. The codec used native typed-array
Base64 encoding; each 1 MiB payload contained 1,398,104 wire characters.

| Measurement                                              | Numeric-array baseline |     Base64 run |
| -------------------------------------------------------- | ---------------------: | -------------: |
| Synchronous payload preparation and submission           |               414.6 ms |        30.6 ms |
| Save submission to next paint                            |               454.6 ms |        76.4 ms |
| Native invocation synchronous parts, A / B               |       147.5 / 153.2 ms |  8.3 / 10.0 ms |
| Payload preparation, A / B                               |         70.5 / 42.8 ms |   5.3 / 6.2 ms |
| Two 1 MiB saves plus search, complete                    |               886.1 ms |       312.6 ms |
| Tab activation after requests were submitted, during I/O |                40.0 ms |        45.8 ms |
| Additional 1 MiB tab opening P95 (8 samples)             |               349.1 ms |       346.8 ms |
| Tab switch P50 / P95 (16 samples)                        |        45.0 / 355.8 ms | 44.2 / 54.0 ms |
| Process start to first editable observation, upper bound |               5,703 ms |       5,253 ms |

The measured synchronous submission span decreased by about 93%, and
submission-to-paint decreased by about 83%. Search returned its unique target
without truncation. These are two individual diagnostic runs; scheduling,
cache and background activity are not controlled enough to infer stable
tab-tail or exact startup improvements from these samples.

| Phase                          | Private bytes, process sum | Working set, process sum |
| ------------------------------ | -------------------------: | -----------------------: |
| 10 MiB document ready          |                  243.1 MiB |                479.0 MiB |
| Nine document tabs             |                  385.2 MiB |                625.0 MiB |
| After concurrent I/O           |                  435.7 MiB |                674.2 MiB |
| After eight tabs close         |                  437.5 MiB |                676.4 MiB |
| After ten further idle seconds |                  414.0 MiB |                654.0 MiB |

Editor instances returned from 1 to 9 to 1. The seven-process memory totals
remain high after tabs close; the lower totals in this run do not establish
that retention is fixed or identify a leak. Working-set sharing, unforced GC,
Debug-build, startup-observation, and release-comparison limits above still
apply. No application latency gate is inferred from this one follow-up run.

The report and verified screenshot are in
`test-results/native-performance/run-TTL3qj/`; the successful diagnostic log is
`test-results/byte-transport/performance.log`. The wire contract is documented
in [ADR 0014](../../docs/adr/0014-compact-native-byte-transport.md).

## Cached editor preference reuse — 2026-10-15

Two browser baselines reproduced theme recreation when activating cached tabs
with unchanged preferences, including after a real font/wrapping update. The
fix compares normalized values, dictionary contents and callback identity before
reconfiguration, and the UI supplies a stable dictionary callback. Eleven new
core cases and two browser flows cover real updates as well as no-op activation.

Four fixed-executable native diagnostics ran in baseline/optimized/optimized/
baseline order. Each used the same nine corpus hashes and host metadata, fresh
application profiles, real save-byte verification and actual sampled executable
path/PID. Baseline executable SHA-256 is
`F9F15CA8C5255153C8F13A4909C45AAA755CD9303DDC648C504B8ED6945DB0D5`;
optimized is
`0488C84D51AA12F133E5FEA3726177C255160CF75DE44D116D589C0BC26618BF`.
The tool now accepts `MDEDITOR_NATIVE_PERF_BINARY`, records the binary SHA-256
and checks it again after execution. `MDEDITOR_NATIVE_PERF_LABEL` identifies the
experiment; `MDEDITOR_NATIVE_PERF_BUILD` is a caller-supplied profile description,
not independent proof of compilation flags. Without that description an explicit
binary is labelled as having an unverified build profile.

| Run      | Open P95 | Switch P50 / P95 | I/O submission to paint | Idle private-memory sum |
| -------- | -------: | ---------------: | ----------------------: | ----------------------: |
| Before 1 | 416.6 ms |   46.6 / 56.4 ms |                 73.6 ms |               392.1 MiB |
| After 1  | 228.0 ms |   46.7 / 57.3 ms |                 61.3 ms |               384.7 MiB |
| After 2  | 474.3 ms |  46.5 / 186.8 ms |                 62.4 ms |               358.2 MiB |
| Before 2 | 244.4 ms |  51.2 / 274.6 ms |                 74.2 ms |               387.2 MiB |

Each switch distribution has 16 samples. Memory is the application/WebView
private-byte sum ten seconds after eight tabs close; GC is not forced. Exact
cold start, power state, filesystem caches and background scheduling are not
controlled. The samples do not establish stable tab-tail improvement, a leak
fix, Release-build performance or Typora parity. The failed first attempt used a
default capability path instead of the requested snapshot and produced no valid
measurement; service and capability paths were then aligned.

All four reports and the strict paired audit are retained under
`test-results/native-performance/` and `editor-preferences-paired-audit.json`.
Individual run paths, intermediate failures and current functional acceptance are
listed in the [implementation ledger](../../docs/TYPORA_EXPERIENCE_IMPLEMENTATION.md).

## Current application diagnostic — 2026-10-16

The current verified worktree ran the existing isolated native diagnostic with
the production frontend, Debug Rust and WebDriver feature on the reference
i7-10510U host. The active Windows power scheme was observed as Balanced
(`381b4222-f694-41f0-9685-ff5bb260df2e`); it was not changed. The workflow passed
and retained its report/manifest in
`test-results/native-performance/run-4j8ZVT/`, with log
`test-results/application-performance-current-baseline.log`.

| Measurement                                     |         Result |
| ----------------------------------------------- | -------------: |
| Process start to observed editable, upper bound |       6,525 ms |
| Eight additional tabs, open P95                 |       185.9 ms |
| Sixteen tab switches, P50 / P95                 | 46.7 / 55.2 ms |
| Concurrent save submission to next paint        |        58.4 ms |
| Ten seconds after closing, private-memory sum   |      370.1 MiB |
| Editor instance counts                          |      1 → 9 → 1 |

The original corpus files remained unchanged and both concurrent saves were
verified by the existing workflow. These are individual diagnostics, not exact
cold-start, release-build, memory-leak or causal improvement claims. The current
default native workflow does not measure typing through the application shell.

The dedicated `native-typing.spec.mjs` is selected by
`MDEDITOR_NATIVE_PERF_TYPING=1`. Its first successful calibration is
`test-results/native-performance/run-xw6QeB/typing-report.json`, using the immutable
before executable (SHA-256
`4ff16c09fe0f0e556ddccf9a51ed7b1e29d6dc1e375c50fce37019afe0ec1512`).
Both source and hybrid modes completed 15 public element-input/undo samples, and
the final canonical-copy and disk hashes matched the original 10 MiB corpus.
Every accepted sample began at an observed `input` capture; the native driver's
element input path did not emit `beforeinput` or `keydown`. The timing therefore
includes application revision and two further frame opportunities after DOM
input, not physical key latency or OS IME. Recovery/statistics remained enabled.

Earlier attempts `run-PU2o7K`, `run-2TcqY2` and `run-YIgaDq` failed calibration
and provide no accepted timings. Their logs and reports remain retained. The
first used an incorrect revision selector; the latter two used an action-key
path that emitted keydown without inserting text. Automatic approval quota had
temporarily prevented execution earlier in the day; execution resumed after
18:29. The denied read did not execute.

### Paired bounded-notification diagnostic

Four fresh sequential runs used immutable before/after executables in ABBA
order. Each run measured 15 source and 15 hybrid samples. All 120 samples
completed; every run restored the complete canonical-copy hash and retained the
original disk corpus. The probe hash stayed fixed, and the observed power scheme
was Balanced before and after. The production frontend was embedded in Debug
Rust/WebDriver builds; CPU scheduling, temperature and caches were uncontrolled.

| Run                     | Source P50 / P95 (ms) | Hybrid P50 / P95 (ms) |
| ----------------------- | --------------------: | --------------------: |
| Before 1 — `run-V7SEoZ` |          76.0 / 303.4 |          75.9 / 218.0 |
| After 1 — `run-bIPzt0`  |          57.7 / 420.2 |          61.3 / 396.3 |
| After 2 — `run-XYkDhd`  |          60.9 / 304.8 |           59.3 / 79.2 |
| Before 2 — `run-vXzUY2` |          65.4 / 308.8 |          64.8 / 222.8 |

Both after runs had lower medians than both before runs in these diagnostics.
The tails were inconsistent and sometimes worse. With only 15 samples per mode
per run, the nearest-rank P95 is the maximum sample. These results establish no
stable P95 improvement, latency acceptance, physical-keyboard/IME performance,
split-preview performance or Typora parity. The verified structural improvement
is removal of the application's unnecessary whole-document snapshot on every
edit; recovery and statistics still take their scheduled snapshots/work.

Exact report copies and fingerprints are retained in
[input-performance evidence](../../docs/assets/input-performance/evidence.json).
The strict audit is `test-results/edit-metadata-paired-audit.json`; full sample
logs, intermediate calibration failures and immutable binaries remain under
`test-results/`. After executable SHA-256:
`24a0c457c48c4002429741df5706b4cb629ff51406cd0eabe143e24c5e1bd9e2`.

### 2026-10-21: Native recovery freshness and larger typing samples

The native public-input probe now accepts
`MDEDITOR_NATIVE_PERF_TYPING_SAMPLES=1..100` (default 15). After timing, it also
checks the automatic recovery file for the latest revision and complete source,
in addition to canonical-copy and original disk hashes. Recovery/statistics stay
enabled. It does not force an extra recovery write to satisfy that assertion.

Four fresh sequential local Release/WebDriver runs used 100 source and 100 hybrid
samples each, in ABBA order. All 800 input/undo samples restored the complete
canonical-copy and disk hash. Both original runs failed the unchanged latest
recovery check; both final runs persisted revision 400 and the exact 10 MiB source.
The failed original spec exits remain preserved and are not counted as passes.

| Run                     | Source P50 / P95 (ms) | Hybrid P50 / P95 (ms) | Latest recovery            |
| ----------------------- | --------------------: | --------------------: | -------------------------- |
| Before 1 — `run-wO4TVB` |          61.6 / 379.7 |           55.6 / 98.0 | Failed                     |
| After 1 — `run-7Qnnzg`  |          60.7 / 379.1 |          57.4 / 166.6 | Revision 400, exact source |
| After 2 — `run-I9XQse`  |          62.1 / 376.7 |          58.0 / 170.3 | Revision 400, exact source |
| Before 2 — `run-Gwa5qr` |          59.9 / 401.7 |          56.9 / 211.9 | Failed                     |

P50/P95 use nearest rank. P50 values are similar; source P95 remains roughly
377–379 ms after the change, and hybrid before/after ranges overlap. There is no
accepted stable overall tail-latency improvement. These native timings are not
the standalone editor dispatch budget, physical-keyboard/IME latency, display
scanout, split-preview acceptance or release certification.

The verified fix bounds pending recovery writes and captures canonical state at
the queue head, retaining retry and ordered clear behavior. Recovery saves use a
raw byte request while preserving the file format and atomic replacement. A
controlled slow-write browser regression independently failed before the fix
(second write revision 2 while current revision 3) and passed afterward.

The i7-10510U machine had eight logical CPUs, about 8 GiB RAM and the same Balanced
power-scheme GUID throughout. Scheduling, temperature and caches were uncontrolled.
Executables and source snapshots were fixed but the worktree was dirty. The
archive validates 270 general source/test/config entries, 168 builds/executables,
and four separately recorded diagnostic inputs (one overlaps the general list).
Seven image goldens and dependency fingerprints are unchanged. Functional gates
were 2820 unit checks, 28 focused and 1032 complete browser checks, 103 Rust tests
(five explicit integration tests ignored), strict Clippy and three final native
transport/restart checks. Full native acceptance was not rerun this stage.

Reports, incomplete exploratory runs and verification scripts are in the
[recovery evidence archive](../../docs/assets/recovery-transport/README.md).
See the [audit](../../docs/LONG_DOCUMENT_INPUT_AUDIT_2026-10-21.md) and
[ADR 0079](../../docs/adr/0079-raw-recovery-transport.md). The overall Typora goal
and long-document latency investigation remain active.

### 2026-10-21: Statistics reuse and unchanged native input tails

Stage 0080 fixes statistics lost after mode changes and caches completed numeric
totals by immutable document. Three 10 MiB model selection updates drop from
3722–4201 ms to 0.195–0.870 ms; these are model diagnostics, not application input
latencies. All 745 old/new Unicode boundary comparisons agree.

The same unchanged native probe ran four fresh optimized Release/WebDriver apps,
100 source and 100 hybrid samples each, with recovery/statistics enabled:

| Run                     | Source P50 / P95 (ms) | Hybrid P50 / P95 (ms) |
| ----------------------- | --------------------: | --------------------: |
| Before 1 — `run-NjyXhk` |          58.4 / 362.8 |           56.4 / 69.3 |
| After 1 — `run-zTwiNS`  |          59.8 / 376.1 |          58.4 / 155.1 |
| After 2 — `run-k83Rua`  |          62.5 / 388.3 |           55.7 / 77.0 |
| Before 2 — `run-4sAu2L` |          60.3 / 376.6 |           56.8 / 68.1 |

All four runs exit successfully, restore complete canonical source/disk and
persist the latest exact revision-400 recovery. After-run hybrid P95 values are
higher than both baselines. No stable native input-tail improvement is accepted.
The separate before/after CPU profiles still associate statistics with slow
windows and retain idle/frame delays; neither profile enters this timing table.

Final gates are 2832 unit and 1033 complete browser checks (13.3m, no skipped or
flaky checks). Full native and Rust gates were not rerun; Rust source is unchanged.
The fixed snapshot covers 270 general inputs, 162 application frontend files,
two executables and four diagnostic inputs. The model module is separately
verified. See the [audit](../../docs/STATISTICS_INPUT_USABILITY_AUDIT_2026-10-21.md),
[96-artifact archive](../../docs/assets/statistics-input/README.md) and
[ADR 0080](../../docs/adr/0080-document-statistics-reuse.md). Overall Typora work
and physical-input, memory, clipboard and output acceptance remain open.

### 2026-10-21: Recovery worker and frame-yield experiments rejected

Both experiments are withdrawn. A worker-only trace shortened recovery timer
P95/max from 154.7/209.1 ms to 52.1/61.8 ms, but its fresh ABBA experiment raised
hybrid P95 from 166.5/168.0 ms before to 273.4/290.5 ms after. The frame-yield
trial did not establish lower source P95. These local timer and input measures
cannot be substituted for one another.

All eight uninstrumented runs restore full canonical source/disk and exact
revision-400 recovery (1600 samples total). Two separate traces and an earlier
uninstrumented control retain another 600 exploratory samples, excluded from
the ABBA comparisons. A qualified Win32 observation returned no valid foreground
handle. No foreground, background-throttling cause, physical-keyboard or OS-IME
acceptance is established.

Product source, tests and the generated Release executable return to the
authenticated stage 0080 baseline; previous accepted statistics fixes remain.
See the [rejected-experiment audit](../../docs/BACKGROUND_WORK_INPUT_AUDIT_2026-10-21.md),
[evidence archive](../../docs/assets/cooperative-background-work/README.md) and
[ADR 0081](../../docs/adr/0081-native-recovery-worker.md). Overall work stays active.

### 2026-10-23: Statistics reuse across immutable text subtrees

Stage 0087 retains the counting and cancellation contracts of stage 0080, while
reusing completed numeric totals for unchanged public `Text.children` subtrees.
Values contain only numbers and public results are copied. No worker, recovery,
native code, dependencies or document writes change.

Four fresh Node model processes use the same 10485760-byte mixed corpus
(`09c83e9fbe64693370313e6388cf8966acbedba944656a6c1fc50a04f8bbc287`),
in before/after/after/before order. Each cold scan is followed by six insert/remove
recounts at the start, middle and end. Independent full-string count comparisons
and the final exact-source hash pass throughout.

| Round    | Cold scan (ms) | Local recount range (ms) | Lines scanned per recount |
| -------- | -------------: | -----------------------: | ------------------------: |
| Before 1 |         2221.8 |            2161.0–2557.1 |                    611493 |
| After 1  |         2422.8 |              0.140–0.219 |                     32–37 |
| After 2  |         2320.4 |              0.137–0.316 |                     32–37 |
| Before 2 |         2051.7 |            2317.2–2739.0 |                    611493 |

The model has no view, parser or recovery job. These values are statistics work,
not application/native/physical input latency. Cold scanning is slightly slower;
warm model heap is approximately 2.37 MiB higher. Raw GC/heap readings do not prove
peak memory, retention causes or leaks. Long single lines and large selections
still require scanning, and native input P95 remains unaccepted.

The final authenticated old source fails three deterministic work-bound checks;
the same final test hash is fixed with the successful 2852-unit project check.
Six focused and 1116 complete browser checks (15.1m) and a default-feature native
Release compile pass with exit zero. Four actual Chrome images check a small
Unicode sample's counts, exact undo, mode change and selection, not large-input
timing. The archive verifies 73 raw artifacts, 275 inputs, 162 frontend files and
the independent executable. Full native/physical IME and overall parity remain
open. See the [audit](../../docs/STATISTICS_TREE_REVIEW_2026-10-23.md),
[evidence](../../docs/assets/statistics-tree/README.md) and
[ADR 0087](../../docs/adr/0087-statistics-text-subtrees.md).

### 2026-10-23: Cooperative statistics for long fragments

Stage 0088 yields before normalization of fragments longer than 16384 UTF-16
units. NFC partitions are cut only before ASCII; unsplittable non-ASCII runs
remain atomic for normalization. Counting streams code points, retains ordered
word-regex semantics and checks the shared budget. Short-fragment fast paths,
immutable subtree caches and exact canonical source remain intact.

The first streaming candidate reduced heartbeat gaps but added excessive total
counting time. Its source/module and four fresh before/after/after/before model
processes (64 samples) remain archived. Common-character fast paths were then
checked against the old whole-string reference across complete Latin-1, basic
Han and Hangul syllable ranges. The final candidate uses a separate four-process
sequence, another 64 samples, covering approximately 1/10 MiB, four corpus types,
document and full selection. Each result and complete source matches the old
reference. Reference work and forced GC are outside timing; selected cases reuse
completed document totals. No build or tests ran alongside these measurements.

Ranges below combine both final rounds per version and document/selection cases
at approximately 10 MiB, in milliseconds:

| Corpus                      | Before max timer gap | After max timer gap | Before elapsed | After elapsed |
| --------------------------- | -------------------: | ------------------: | -------------: | ------------: |
| ASCII word                  |          349.0–364.0 |           23.2–24.5 |    365.1–380.4 |   815.9–947.4 |
| Han                         |          541.2–568.3 |           22.5–25.6 |    565.6–581.3 |   392.6–500.5 |
| Combining accent and spaces |          359.8–369.0 |           23.1–23.7 |    360.9–390.9 |   695.9–890.1 |
| Decomposed Hangul           |          108.2–120.2 |           26.3–40.4 |    126.7–150.5 |   198.1–239.5 |

After synchronous API prefixes are 0.07–0.17 ms. These are 1 ms Node heartbeat
observations, not application/native/physical input P95. Elapsed includes one
final zero-delay observation timer. Scheduling granularity is uncontrolled and
the 8 ms check budget is not a hard pause ceiling. Total counting is slower for
ASCII, combining and Hangul samples. The decision accepts cancellable cooperative
scanning, not a universal throughput gain; peak memory remains unaccepted.

The final same-test old-source replay fails two pre-normalization cancellation
checks (38/40 pass). Current 2871 unit, 10 focused and 1120 complete browser
checks (17.0m) and a default-feature Release compile pass with exit zero. Four
actual Chrome images verify a 18001-unit NFD line, insertion/full selection,
single undo and a hybrid grapheme selection. Two native inventories after an
explicit candidate launch return no matching executable path; no native editing
input is sent. The archive verifies 77 raw artifacts, 275 inputs, 162 frontend
files and the independent executable. Native UI/IME, input P95, memory and overall
Typora parity remain open. See the
[audit](../../docs/STATISTICS_SLICES_REVIEW_2026-10-23.md),
[evidence](../../docs/assets/statistics-slices/README.md) and
[ADR 0088](../../docs/adr/0088-statistics-fragment-slices.md).

### 2026-10-27: Current native distributions and recovery serialization

Stage 0096 changes no product, test or build configuration. The stage-0095
production frontend and Debug Rust/WebDriver executable are fingerprinted before
and after four fresh, sequential jobs. The power scheme is observed as Balanced
before and after the three uninstrumented jobs. No builds or other tests run
during these measurements.

Two uninstrumented runs each measure 50 source and 50 hybrid insert/undo samples
in a 10 MiB mixed document. Every run restores the complete canonical-copy and
disk hashes and persists exact latest revision-200 recovery.

| Run    | Mode   | P50 ms | P95 ms | Maximum ms | Above 100 ms |
| ------ | ------ | -----: | -----: | ---------: | -----------: |
| First  | Source |   56.1 |   69.6 |      154.3 |         1/50 |
| First  | Hybrid |   51.6 |   74.6 |       76.5 |         0/50 |
| Second | Source |   54.0 |   69.0 |      169.2 |         1/50 |
| Second | Hybrid |   54.3 |   68.2 |      176.0 |         2/50 |

All accepted samples start at public element input, then observe application
revision and two further animation frames. They are not physical-key/IME,
display-scanout or default Release-profile latency. The former roughly 377 ms
source P95 is not reproduced; no causal before/after improvement is claimed.
Four samples above 100 ms remain despite the lower P95 values.

The unchanged application diagnostic verifies editor instances 1→9→1, untouched
corpora, two exact 1 MiB saves and the expected search result. Process-start to
observed-editable upper bound is 5836 ms; open-eight-tab P95 is 225.0 ms;
16-switch P50/P95 is 43.8/56.3 ms; concurrent I/O submission to later paint
opportunity is 87.3 ms. Process-group private bytes are 278.2 MiB initially,
380.6 MiB with tabs, 408.7 MiB after I/O and 412.3/386.5 MiB immediately/ten idle
seconds after closing. These point observations prove neither peak memory nor a
leak; the startup upper bound is not cold-start time.

A separate instrumented 100-sample run, excluded from the table, restores source,
disk and recovery and records a lossless trace. Exact-bundle function mapping
finds 39 recovery callbacks, 13 at least 50 ms, with P95/max 152.353/155.850 ms.
Two roughly 194 ms input windows overlap 120.774/140.028 ms callbacks; CPU samples
attribute about 96.425/101.962 ms to synchronous JSON.stringify/TextEncoder
serialization in each window. This identifies a current blocking path, not the
benefit of a proposed fix. The previously rejected Worker remains withdrawn.
Cooperative byte-exact serialization is the next candidate to validate against
complete native input distributions and recovery safety.

See the [current audit](../../docs/CURRENT_PERFORMANCE_REVIEW_2026-10-27.md) and
[49-artifact evidence](../../docs/assets/current-performance/README.md). Product
gates remain bound to the unchanged stage-0095 bytes; they are not rerun or counted
again in this diagnostic stage. Overall parity, OS clipboard/IME, Release-profile
performance, peak memory and later output-page visuals remain open.

### 2026-10-27: Cooperative recovery encoding

Stage 0097 retains the existing JSON format and synchronous API, adding an async
encoder for the native adapter. It captures immutable text references and copies
matching metadata before yielding, escapes strings in 16Ki UTF-16 fragments with
surrogate-pair boundaries, and encodes/assembles UTF-8 cooperatively with an 8 ms
work budget. GC, allocation and canonical-text capture are not hard-bounded by
that budget. There is no Worker or native storage/protocol change.

The final identical 43-test controlled synchronous wrapper passes 40 byte/data
cases and fails three task-yield contracts. The candidate passes all 43; the
100-file/3117-unit check, complete 1285-browser run (18.9m), three native recovery
transport/restart checks and default-feature Release compile pass.

A declared fresh ABBA comparison uses unchanged public input/corpus probes and
the same Debug Rust/WebDriver features. Each process measures 100 source and
100 hybrid input/undo samples. All 800 samples restore full canonical source and
disk hashes and persist exact latest revision-400 recovery. No builds or other
tests run alongside the measurements; observed power scheme remains Balanced.

| Run      | Source P50/P95/P99 ms | Source max ms | Hybrid P50/P95/P99 ms | Hybrid max ms | Above 100ms, both modes |
| -------- | --------------------: | ------------: | --------------------: | ------------: | ----------------------: |
| Before 1 |       57.5/66.8/134.2 |         164.2 |        52.9/64.2/67.6 |          77.7 |                   2/200 |
| After 1  |        56.0/69.9/83.6 |          84.7 |        58.1/76.2/83.1 |         103.6 |                   1/200 |
| After 2  |        51.7/67.6/70.8 |          71.5 |        55.8/73.0/79.4 |          81.8 |                   0/200 |
| Before 2 |       49.4/69.9/166.8 |         183.0 |       53.7/75.0/161.7 |         180.9 |                   5/200 |

Both candidate source P99/max values are below both old runs. Hybrid medians are
roughly 2–5 ms higher and hybrid P95 ranges overlap; not every percentile or
condition improves. Combined-mode P99 is not lower than both baselines in both
candidate rounds. The decision accepts bounded background work and the observed
source tail reduction, with the mixed central/hybrid results retained. It does
not establish a universal speedup or a distribution guarantee.

A separate instrumented candidate run restores source/disk/revision-200 recovery
and reports no trace loss. Source-mapped recovery callbacks have P95/max
29.799/49.353 ms, with none at least 50 ms; the prior separate reference trace has
152.353/155.850 ms and 13 such callbacks. In their roughly 36-second measured input
intervals, main-thread tasks at least 50 ms number 12 before and 2 after; the
candidate still has a 66.341 ms task. These traces are descriptive corroboration,
excluded from ABBA timings and not a controlled trace-to-trace causal estimate.

The production frontend, 293 inputs, 162 frontend files, two programs, seven
unchanged visual goldens and 125 archived artifacts verify. See the
[review](../../docs/COOPERATIVE_RECOVERY_REVIEW_2026-10-27.md) and
[evidence](../../docs/assets/cooperative-recovery/README.md). Input capture through
application revision and later frames is not physical-key/IME or scanout timing;
Debug measurements do not establish default Release performance. Full native
clipboard acceptance, peak memory, remaining long tasks and overall parity stay
open.
