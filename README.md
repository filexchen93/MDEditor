# MDEditor

MDEditor is a local-first Markdown desktop editor. Your Markdown text is the document: live formatting, previews and exports are derived from it without rewriting the source.

**Project status:** [0.1.1 for Windows x64 is released](https://github.com/filexchen93/MDEditor/releases/tag/v0.1.1). The 0.2.0 source adds synchronized split scrolling, a command palette, personal spelling dictionaries and image actions; it is not yet a public installer release. The first-release development phase is closed; subsequent fixes and improvements are driven by actual user feedback. macOS and Linux remain source and CI compatibility targets. See the [post-release plan](docs/POST_RELEASE_PLAN.md), [roadmap](docs/ROADMAP.md) and [platform support](docs/PLATFORM_SUPPORT.md).

## What you can do

- **Write and recover safely:** work in multiple tabs with independent undo histories; preserve UTF-8 BOM, line endings and final newlines; compare external changes, reload or save a protected copy; save atomically and recover unsaved work after a crash. Restart restores saved tabs, the folder, caret and reading positions from current disk contents.
- **Edit Markdown directly:** use source, hybrid or split views, use the formatting toolbar, find and replace text, navigate the outline, edit GFM tables and task lists, and use focus or typewriter mode.
- **Work with local files:** open individual documents or an explicitly authorized folder, search the workspace, follow local links and import images by file picker, paste or drag and drop. Right-click a document tab to rename, copy its path or reveal it; F2 renames the active file.
- **Preview and export:** render KaTeX, Mermaid and local images; export sanitized HTML and PNG; directly export PDF with heading bookmarks and print presets on Windows, or use system printing; and optionally export DOCX through Pandoc with a persistent local Word reference template. Offline US/UK English spellcheck is opt-in.

The Markdown profile covers CommonMark, GFM tables, task lists, strikethrough and autolinks, plus footnotes, YAML front matter, `[toc]`, GitHub alerts, math and Mermaid. Markdown remains the only saved document state.

## Run from source

The browser-hosted development mode needs Node.js 22.13 or newer and pnpm 11 via Corepack. The native app also needs Rust and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/).

```shell
corepack enable
pnpm install
pnpm dev
```

`pnpm dev` starts the browser-hosted frontend. For native file dialogs and other desktop features, run `pnpm desktop dev` after installing the Tauri prerequisites. In the app, the **文件** menu provides New, Open, Open Folder, Recent Files and Save As; Search and Save are in the top bar.

## Development and checks

| Command                    | Purpose                                          |
| -------------------------- | ------------------------------------------------ |
| `pnpm run check`           | Check formatting, build, lint and run unit tests |
| `pnpm test:e2e`            | Build and run Playwright browser tests           |
| `pnpm build:native-test`   | Build the isolated native test app               |
| `pnpm test:native`         | Run native Tauri/WebView tests                   |
| `pnpm test:native:session` | Check saved-session restoration across processes |
| `pnpm test:native:manual`  | Launch the Windows manual acceptance app         |

Native tests use isolated data directories. Automated composition tests do not establish system IME, physical-keyboard or native-dialog behavior. On 2026-09-28 the maintainer closed the first-release phase without completing the remaining manual acceptance checklist; it is retained for historical reference and optional targeted diagnosis. Automated checks remain required for relevant changes. See the [contribution guide](CONTRIBUTING.md).

## Distribution

The [released Windows x64 installer](https://github.com/filexchen93/MDEditor/releases/tag/v0.1.1) is unsigned and includes a SHA-256 checksum. Future builds continue to be built and uploaded manually. Signing, built-in updates and automated publication are deferred. See the [0.1.1 release record](docs/RELEASE_NOTES_0.1.1.md) and [distribution checklist](docs/MANUAL_DISTRIBUTION.md).

## Project documents

- [Roadmap](docs/ROADMAP.md) and [Typora capability plan](docs/TYPORA_PARITY_PLAN.md)
- [Post-release plan](docs/POST_RELEASE_PLAN.md) and [feedback-entry proposal](docs/FEEDBACK_ENTRY_PROPOSAL.md)
- [Architecture decisions](docs/adr) and [platform support](docs/PLATFORM_SUPPORT.md)
- [Contributing](CONTRIBUTING.md) and [security reporting](SECURITY.md)

## License

Copyright 2026 MDEditor contributors. The project code is licensed under **GNU GPL version 3 only** (`GPL-3.0-only`); see [LICENSE](LICENSE). GPLv3 permits commercial use. If you distribute the program or a modified version, you must comply with its source-code and redistribution terms.

Third-party components retain their own licenses. Previously released Apache-2.0 versions retain their original license.
