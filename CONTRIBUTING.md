# Contributing to MDEditor

Thank you for helping build a reliable Markdown editor. Correctness and document safety take precedence over feature count.

## Set up the repository

Install Node.js 22.13 or newer, enable Corepack, then install the locked dependencies:

```shell
corepack enable
pnpm install --frozen-lockfile
pnpm run check
```

Native work also requires stable Rust and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/). Keep core logic in the TypeScript packages so it remains testable without Tauri.

## Change rules

- Markdown source is the canonical state. Do not introduce an HTML, DOM or AST source of truth.
- Do not serialize and rewrite an entire document to implement a local edit.
- Preserve encoding, BOM, line endings and final-newline state in document I/O.
- Keep dependencies moving in the direction documented in the README and ADRs.
- Treat Markdown, HTML, URLs, images and diagrams as untrusted input.
- Add regression coverage for behavior changes, including Chinese text and paths where relevant.
- Record decisions that change an accepted architecture boundary in a new or superseding ADR.

## Quality gates

Run `pnpm run check` before opening a pull request. UI changes must also pass `pnpm test:e2e`; native changes must pass `cargo fmt --check`, Clippy with warnings denied, and Rust tests from `apps/desktop/src-tauri`.

Commits should be focused and explain why the change is needed. Pull requests must describe user-visible effects, risks to source fidelity or file safety, tests performed, and follow-up work deliberately left out.

For a built-app browser run, set `PLAYWRIGHT_BUILT_SERVER=1` before running
`pnpm test:e2e` (optionally set `PLAYWRIGHT_PORT`). The test runner starts and
closes its own strict localhost preview of `apps/desktop/dist`. An occupied port
fails startup instead of silently reusing a different app. The existing default
development server and caller-managed `PLAYWRIGHT_EXTERNAL_SERVER=1` modes remain
available when built-server mode is unset.

Run `pnpm run check` before a built-server browser run. Do not run another desktop
build concurrently: the preview serves `apps/desktop/dist`, which those builds
rewrite. Keep the tested output directory unchanged until the browser run ends.

## Specification fixtures

Do not refresh official Markdown fixtures as a side effect of dependency installation. Run `pnpm fixtures:spec` deliberately, review changed source hashes and counts, and include the reason in the pull request.
