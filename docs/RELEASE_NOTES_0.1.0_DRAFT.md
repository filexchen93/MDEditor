# MDEditor 0.1.0 release notes — retired draft

This draft was superseded by the [published 0.1.0 release record](RELEASE_NOTES_0.1.0.md). The installer was published on 2026-09-24. On 2026-09-28 the maintainer closed the first-release phase and cancelled its remaining manual acceptance work; no pending field below remains an active task. The old proposed scope is retained for reference.

## What is included

- Local Markdown editing with UTF-8/BOM and line-ending preservation, atomic
  saves, external-change protection and crash recovery.
- Source and hybrid writing modes with reversible previews, Markdown formatting,
  tables, outline, search, statistics, and optional focus and typewriter modes.
- Authorized folder workspaces with file and image management, local links,
  repository search and opt-in auto-save.
- Styled and unstyled HTML, print/PDF and PNG output using the shared sanitized
  Markdown pipeline. DOCX export is available when Pandoc is installed.
- Local document themes and optional offline English spellcheck.

## Supported package

- Windows x64, Windows 10 1809 or newer, with the evergreen WebView2 runtime.
- The installer is unsigned. Windows may show an unknown-publisher or SmartScreen
  warning; verify its SHA-256 checksum and source commit before running it.
- macOS and Linux remain source and CI targets. This release draft does not
  announce packages for them.

## Known limitations

- DOCX export needs a separate Pandoc installation.
- Built-in spellcheck currently offers US and UK English dictionaries only.
- There is no built-in update service, cloud sync or executable plugin support.

## Final disposition of the original evidence fields

- Source commit: `8aa38382dafb84deaab594cfd733e7fa06d6d0e0`
- Installer: `MDEditor_0.1.0_x64-setup.exe`
- Installer SHA-256: `df9ee18ffa3b6180fe492725f9447a5e96ff07d7ac178bf60f4e661f71d8f252`
- Formal installed-package smoke record: incomplete; remaining first-release manual acceptance retired on 2026-09-28.
- Formal Windows display, physical keyboard and system IME record: incomplete; remaining first-release manual acceptance retired on 2026-09-28.
- Cross-platform CI for the released commit: [12/12 passed](https://github.com/filexchen93/MDEditor/actions/runs/36014861472).

Use the final release record rather than this draft for current status. Browser/WebDriver evidence does not establish the retired system checks. Future delivery follows [Manual unsigned distribution](MANUAL_DISTRIBUTION.md).
