# Manual unsigned distribution

This project is licensed under GPL-3.0-only. Builds are created locally and
uploaded manually. Code signing, automatic updates and an automated release
pipeline are intentionally deferred.

Windows x64 [0.1.0 is released](https://github.com/filexchen93/MDEditor/releases/tag/v0.1.0). On 2026-09-28 the maintainer closed the first-release phase and stopped its remaining manual acceptance work. Subsequent releases are driven by user reports; automated checks, artifact provenance and checksums remain part of the delivery process. See the [post-release plan](POST_RELEASE_PLAN.md).

The current public Windows x64 release is [0.1.1](RELEASE_NOTES_0.1.1.md), built from clean source commit `213524ecddf368113f2ad3782e297954e5900e6e`. Its uploaded installer and checksum were downloaded again and verified. The 0.2.0 source work is a separate experience iteration and is not yet a public installer release.

## Current distribution target

- Primary artifact: unsigned Windows x64 installer.
- macOS and Linux: source and CI compatibility targets; package only on demand and
  only when the resulting artifact can be tested on that platform.
- Upload location: the Git hosting service's release/download area rather than the
  repository's ordinary source history.

Unsigned installers can produce SmartScreen or unknown-publisher warnings. Every
download page must state this clearly and link back to the exact source commit.

## Packaging preparation

The initial version is `0.1.0` in the workspace packages, Cargo and Tauri
configuration. The production Tauri configuration enables the Windows x64 NSIS
target and includes the application icon. A Windows release-mode bundle has been
built at
`apps/desktop/src-tauri/target/release/bundle/nsis/MDEditor_0.1.0_x64-setup.exe`.
Its executable reports product `MDEditor`, company `MDEditor contributors` and
version `0.1.0`; the unsigned installer reports product and version
`MDEditor 0.1.0`.

The original dirty-worktree bundle was packaging evidence only. The published 0.1.0 artifact instead comes from source commit `8aa38382dafb84deaab594cfd733e7fa06d6d0e0`, with its checksum and successful CI recorded in [the release record](RELEASE_NOTES_0.1.0.md). Incomplete formal installed-package and system-input/display checklists remain historical observations; they are not recorded as passed and are no longer outstanding first-release tasks.

## Checklist for every manually shared build

1. Start from a clean, versioned commit and record its commit hash.
2. Install locked dependencies with `pnpm install --frozen-lockfile`.
3. Run `pnpm check` and `pnpm test:e2e`.
4. Run the Rust formatting, Clippy and test gates documented in
   `CONTRIBUTING.md`.
5. Build the installer with `pnpm desktop build`.
6. Review the automated results and document any known issue relevant to the build. Use targeted real-user reproduction when a reported problem needs it; do not require completion of the retired first-release manual checklist.
7. Generate a SHA-256 checksum, for example with
   `Get-FileHash -Algorithm SHA256 <installer>` on Windows.
8. Write short release notes containing the version, commit hash, supported
   platform, important changes, known limitations and unsigned-build warning.
   Use the [0.1.0 release record](RELEASE_NOTES_0.1.0.md) as a reference and include only evidence for the exact shared build. Do not turn cancelled or incomplete checks into passing results.
9. Upload the installer, checksum and release notes manually.
10. Download the uploaded artifact once and verify its checksum before sharing the
    link.

## Deferred work

The following are not defects or release blockers in the current phase:

- Windows or macOS code signing and notarization;
- an in-application updater;
- stable/preview update channels;
- automated Git tag builds or publication workflows;
- formal long-term support, rollback or release-train commitments.

Revisit these controls if artifacts are distributed beyond trusted users, manual
builds become frequent, or unsigned-package warnings prevent normal installation.
