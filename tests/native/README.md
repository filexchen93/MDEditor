# Native Tauri acceptance

Automated native tests remain required for desktop changes. The manual commands below are optional diagnostic tools for checking OS-native dialogs, physical IME and display behavior that WebDriver cannot drive directly. See the [architecture and design document](../../docs/DESIGN.md).

Build and run from the repository root with the Node/pnpm and Rust/Tauri
prerequisites described in the main README:

```shell
pnpm build:native-test
pnpm test:native
pnpm test:native:restart
pnpm test:native:session
pnpm test:native:manual
pnpm test:native:manual:prepare
pnpm test:native:manual:verify
```

The first four commands are automated. On Windows, the manual command builds a
separately identified application without WebDriver, isolates its recovery and
WebView data, seeds a Chinese/space-path BOM+CRLF fixture, launches the app with
production native-dialog behavior and writes an artifact hash summary after the
window closes. Record observations in the generated `MANUAL_RESULT.md` while it is open.
After filling in `MANUAL_RESULT.md`, run `pnpm test:native:manual:verify` (or
append `-- <run-directory>`) to verify that the decisions, environment fields,
build identity and Markdown/HTML/PDF hashes form a complete evidence bundle.
Windows CI runs `pnpm test:native:manual:prepare`; this validates the separate
build configuration, isolation and metadata/hash generation without opening a
window, and is not treated as human acceptance evidence.

Linux requires a display server; CI uses `xvfb-run --auto-servernum pnpm test:native`.
Windows needs permission to create a real WebView2 window. A restricted desktop
sandbox can reject startup with `os error 5` before a WebDriver session exists.

## Windows manual checks

Use the launcher's seeded document and write outputs inside its isolated run
directory.

- **IME and editing.** Type `中文输入，标点。emoji🙂ABC` with the system IME in
  source mode and in hybrid headings, emphasis, tasks and table cells. Confirm
  each phrase appears once and undo/redo reverses and restores it. Check that
  focus and typewriter modes keep the caret visible during composition.
- **Dialogs and byte preservation.** Open the seeded Chinese/space path through
  the system picker. Use Save As, HTML export and Print/PDF, checking both
  successful output and cancellation. Compare BOM, line endings and final
  newline in the saved Markdown. Change the input file externally and confirm
  that saving detects the conflict and preserves the external bytes.
- **Keyboard and display.** With a physical keyboard, navigate tabs, the File
  menu, formatting controls, settings, export and the editor. Check focus
  visibility and return on Escape. Repeat at the narrowest supported window
  width, with a Windows contrast theme and at high display scaling. Confirm
  that controls remain reachable and display changes preserve document bytes
  and dirty state.

Record the actual IME, display configuration and result of each check in
`MANUAL_RESULT.md`. Run `pnpm test:native:manual:verify` after closing the app.

## Automated native coverage

The runner launches the built application with the embedded WebDriver plugin.
It uses real Rust commands for recovery, recent-file opening and saving. No
Tauri invoke mock is installed. The native suite covers:

- A real Windows WebView layout check for the titlebar, formatting toolbar and
  centered editor, including a 500-character unbroken line without horizontal
  overflow. On Windows it also resizes the actual window, waits for editor
  reflow, records measured CSS widths and checks the File menu at narrow width.
- Continuous Chinese/emoji editing, hybrid task interactions, find/replace,
  Markdown pairing, undo/redo, focus/typewriter switches, the print entry point,
  exact latest-snapshot persistence and recovery after a WebView reload.
- Opening an isolated file through the recent-file control, byte-exact UTF-8 BOM
  and CRLF saving in a Chinese path, and refusing to overwrite an external edit
  while retaining the unsaved editor contents.
- Moving a caret to a distant match in a long document and verifying that
  typewriter mode centers it in the real WebView while the full canonical source
  remains byte-for-byte represented by the native recovery snapshot.
- An authorized repository with a Chinese directory name containing a space:
  quick opening nested Markdown, loading its relative local PNG through native
  image reads, saving another nested document to disk and finding that exact
  changed text through native global search.
- Accessibility checks on the real workspace tree, creation and management
  panels, quick open, document and global search views.
- A two-phase restart check. The first WebDriver run writes and verifies the
  latest snapshot before its application process exits. A second WebDriver run
  launches a new application process with the same isolated data directory and
  verifies that it restores the exact source.

The embedded driver synthesizes DOM input. The recent-file select explicitly
dispatches `change` because the driver's option click does not emit it on
WebView2. The separately identified `.native-test` application automatically
accepts only the expected recovery-workspace and discard-before-reload confirmation text because the
official Tauri dialog is an OS-native modal that WebDriver cannot operate. Other
confirmations and production builds continue to use the official asynchronous
dialog API and the minimal `dialog:allow-message` capability. Therefore this
suite certifies the result of accepting recovery/reload, not the confirmation dialog UI
itself. It does not certify physical keyboard/OS IME candidate input.
It intercepts `print()` to avoid a blocking system dialog, so it certifies the
print entry point, not PDF output. Native open/save-as/export dialogs, OS IME
composition and physical keyboard behavior remain manual acceptance items. The
browser suite separately checks IME events and the save-as/export IPC contract.
The native suite checks typewriter scroll geometry in the real WebView.

The WebDriver-only save-copy destination is provided by `MDEDITOR_NATIVE_SAVE_COPY_PATH` inside each isolated run. Native conflict tests compare actual external bytes, reread after confirmation and verify the copy preserves the original and editor undo. Production save-as continues to use the OS picker.

`test:native:session` uses two application processes with one isolated data directory. The first opens authorized files and a folder, renames the active file, and records a distant caret/reading position. Between processes the runner updates that file and removes another fixture, after checking both targets remain inside its run directory. The second verifies restoration, latest disk contents, missing-file handling and saving with fresh authorization. Dirty-draft restoration remains independently covered by `test:native:restart`.

Recovery initialization uses explicit `checking`, `ready` and `unavailable`
states. A failed read or confirmation leaves the existing native snapshot
untouched and disables recovery-store writes for that session; a browser
contract regression verifies that neither clear nor save is issued after such a
failure.

## Isolation and diagnostics

`tauri.webdriver.conf.json` supplies a separate application identifier and its
inline WebDriver capability. The default Cargo feature set excludes the plugin;
the production configuration does not reference its permissions. Keep
`cargo check --no-default-features` in CI: a WebDriver capability placed in the
ordinary `capabilities/` folder would break builds without the optional plugin.

Each runner invocation creates `test-results/native/run-*`. The Rust
`MDEDITOR_NATIVE_TEST_DATA` override exists with the `test-data-override`
feature, which is enabled by both WebDriver and manual acceptance builds.
The scripted runners point it at each run's `app-data` folder. Windows WebView2
uses an isolated profile when launched by those runners. A seeded BOM/CRLF
fixture, recent-file record and Chinese-path repository with a local PNG are
created before the application starts. Worker config reloads reuse the run
directory without reseeding files. Test data never shares the production
recovery or recent-file directory.

Launching the manual acceptance binary directly through a window-control tool
does not inherit the scripted runner's environment overrides. Its separate
`.manual-test` application identifier still keeps it apart from production, but
the run-local `app-data` and WebView2 profile paths are not applied, and the
runner cannot record an exit code or final artifact hashes. Keep such results
as partial observations; do not mark the manual evidence bundle as verified.

Logs, recovery snapshots and fixture files remain in the ignored run directory.
On a failed test, `failure.png` and `failure.html` capture the WebView. CI uploads
these diagnostics on failure, excluding the WebView profile. A passing local
Windows run does not stand in for a passing macOS/Linux CI run.
