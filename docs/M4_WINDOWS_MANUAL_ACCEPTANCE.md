# M4 Windows manual acceptance

> Retired first-release checklist, 2026-09-28. The maintainer closed 0.1.0 delivery and decided not to finish the remaining manual acceptance work. This file preserves the original procedure for history and optional targeted diagnosis. Its instructions are not current release blockers, and unchecked results are not considered passed. Current policy: [post-release plan](POST_RELEASE_PLAN.md).

Use this checklist only after the automated gates pass. It covers behavior that
the embedded WebDriver cannot certify because it synthesizes DOM input or would
otherwise stop at a native system dialog.

## Preconditions

1. Run `pnpm run check`, `pnpm test:e2e`, `pnpm benchmark`,
   `pnpm test:native`, and `pnpm test:native:restart`.
2. Run `pnpm test:native:manual`. It builds a separate application identity
   without WebDriver, starts it with production dialog behavior and prints an
   isolated run directory under `test-results/native-manual/`.
3. Use the seeded input path and output directory printed by the launcher. They
   contain Chinese characters and spaces and do not touch a real notes
   repository or the production MDEditor data directory.
4. The launcher records Windows/WebView2 versions, configured keyboard layouts
   and display scaling when Windows exposes them. Confirm or correct the scale,
   and record the actual input method name/version used for the test. Complete
   the [M6 display and keyboard checklist](M6_WINDOWS_DISPLAY_ACCEPTANCE.md)
   in the same isolated run, including resolution, contrast theme, highest
   scaling, physical keyboard and minimum window size. Capture a screenshot
   only if it contains no private text.
5. Close MDEditor when finished. The launcher writes SHA-256 hashes and byte
   sizes for all fixture/output files to `artifact-summary.json`; record the
   pass/fail decisions in the adjacent `MANUAL_RESULT.md` template.
6. After completing the template, run `pnpm test:native:manual:verify`. The
   verifier selects the latest completed run, or accepts an explicit run path
   after `--`. It rejects unchecked M4/M6 decisions, missing IME/display metadata,
   mismatched build identity, unsafe or changed artifact paths/hashes, and a
   missing Save As Markdown, HTML export or PDF output.

## System IME and writing flow

1. In source mode, enter `中文输入，标点。emoji🙂ABC` through the installed
   Chinese IME candidate window. Compose at least one phrase before committing
   it; do not paste the text.
2. Undo once and confirm the committed phrase is removed exactly once. Redo and
   confirm it returns exactly once. Check that no duplicated Latin letters,
   punctuation or emoji appear.
3. Switch to hybrid mode. Enter Chinese inside a heading, emphasis, a task item,
   a table cell and immediately before/after an inactive preview. Confirm the
   candidate window remains usable and every commit appears once.
4. Enable Markdown pairing. Type `*重点*`, wrap a selected Chinese phrase with
   backticks, skip an existing closing marker, and delete an empty pair. Confirm
   each action is a single undo transaction.
5. Enable focus and typewriter modes in a document longer than two screens.
   Move between the beginning, middle and end using the keyboard and IME. Confirm
   the caret remains visible near the vertical center and composition does not
   cause a jump to another paragraph.

Pass evidence: the saved source contains every committed string exactly once;
undo/redo and mode changes do not alter unrelated bytes. Record any failed text,
the operation immediately before it and whether composition was active.

## Native dialogs and byte preservation

1. Use **Open** and the native file picker to open the Chinese/space path.
2. Enter mixed Chinese, emoji and Markdown, then use **Save As** to create a new
   `.md` file through the native dialog. Confirm cancellation leaves the current
   tab, dirty state and file system unchanged.
3. Reopen both files and confirm their text, newline style, BOM status and final
   newline status shown by the status bar. Compare the file bytes with a trusted
   hex viewer or PowerShell `Format-Hex`.
4. Modify the open file in another editor, then try **Save** in MDEditor. Confirm
   MDEditor refuses the overwrite, retains the unsaved tab text and leaves the
   external file unchanged.
5. Export HTML through the native save dialog. Cancel once, then export to a
   fresh path and an existing path. Confirm cancellation creates nothing and the
   completed HTML opens with the expected headings, task, table, footnote, math
   and Mermaid fallback/rendered structure.
6. Choose **Print / PDF**. Cancel once, then print to a temporary PDF. Confirm the
   dialog is native, cancellation returns to the same editor state, and the PDF
   contains the whole document without clipped tables or code blocks.

Pass evidence: record the safe temporary basenames, byte hashes before and after
each operation, and the final HTML/PDF page count. The isolated run directory is
Git-ignored and may be deleted after the results are copied into the progress
record.

## Result record

Add a dated section to `docs/M4_PROGRESS.md` with:

- Windows, WebView2, IME and display-scale versions;
- pass/fail for the two sections above;
- paths represented only by safe temporary basenames;
- hashes for byte-preservation checks;
- screenshots or issue links for failures;
- the exact commit tested.

Do not mark M4 complete from this Windows checklist alone. The configured
Ubuntu, Windows and macOS CI jobs must also run successfully on the same commit.
