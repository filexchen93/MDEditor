# MDEditor

MDEditor is a local-first Markdown desktop editor. Your Markdown text is the document: live formatting, previews and exports are derived from it without rewriting the source.

## What you can do

- **Write and recover safely:** work in multiple tabs with independent undo histories; preserve UTF-8 BOM, line endings and final newlines; compare external changes, adopt diff hunks, reload or save a protected copy; save atomically and recover unsaved work after a crash. Restart restores saved tabs, the folder, caret and reading positions from current disk contents.
- **Edit Markdown directly:** use source, hybrid live-preview or synchronized split views; use the customizable formatting toolbar, command palette, find and replace, outline folding/navigation/chapter moves, direct GFM table editing (resize, align, sort, rectangular selection), task lists, footnotes, alerts, code highlighting, and focus or typewriter mode.
- **Work with local files:** open individual documents or an explicitly authorized folder, quick-open files (`Ctrl/⌘+P`), reopen closed files (`Ctrl/⌘+Shift+T`), search across the workspace, follow local links and import/manage images with reference-aware link synchronization. Right-click a document tab to rename, copy its path or reveal it; `F2` renames the active file.
- **Preview and export:** render KaTeX math (with LaTeX/MathML copy), Mermaid diagrams (with single-diagram PNG copy and save) and local images; export sanitized styled/unstyled HTML and PNG; directly export Windows PDF with heading bookmarks, pagination, headers/footers and print presets, or use system printing; and optionally export DOCX through sandboxed Pandoc with native footnotes and a persistent Word reference template. Offline US/UK English spellcheck and personal dictionaries are opt-in.

The Markdown profile covers CommonMark, GFM tables, task lists, strikethrough and autolinks, plus footnotes, YAML front matter, `[toc]`, GitHub alerts, math, Mermaid and safe inline/block HTML. Markdown remains the only saved document state.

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

Native tests use isolated data directories. Automated composition tests do not replace physical-keyboard, system IME or OS native-dialog verification. Automated checks remain required for relevant changes. See the [contribution guide](CONTRIBUTING.md).

## Distribution

Download the Windows x64 installer and its SHA-256 checksum from [GitHub Releases](https://github.com/filexchen93/MDEditor/releases). The installer is unsigned and may trigger a Windows SmartScreen warning. For platform requirements and build instructions, see the [manual distribution guide](docs/MANUAL_DISTRIBUTION.md).

## Project documents

- [Architecture and design](docs/DESIGN.md)
- [Manual distribution guide](docs/MANUAL_DISTRIBUTION.md), [0.3.0 release record](docs/RELEASE_NOTES_0.3.0.md), [0.2.0 release record](docs/RELEASE_NOTES_0.2.0.md) and [0.1.1 release record](docs/RELEASE_NOTES_0.1.1.md)
- [Contributing](CONTRIBUTING.md) and [security reporting](SECURITY.md)

## License

Copyright 2026 MDEditor contributors. The project code is licensed under **GNU GPL version 3 only** (`GPL-3.0-only`); see [LICENSE](LICENSE). GPLv3 permits commercial use. If you distribute the program or a modified version, you must comply with its source-code and redistribution terms.

Third-party components retain their own licenses. Previously released Apache-2.0 versions retain their original license.
