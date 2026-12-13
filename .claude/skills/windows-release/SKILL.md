---
name: windows-release
description: Build and verify the Windows desktop build (NSIS installer) for a DmzBot release, locally or through the manual Release workflow (ADR 0009). Use when cutting a release, checking a Windows installer before a release, or when a Windows user reports a broken install. Windows only — there is no macOS or Linux desktop release.
---

# Windows release

A DmzBot release is a **draft prerelease** that the **Release** workflow
assembles by hand (`docs/releasing.md`, ADR 0009). It carries only
`DmzBot-<version>-setup.exe`, a byte-identical `DmzBot-setup.exe` and
`SHA256SUMS.txt`. There is no update feed (`latest.yml`), no blockmap, no
macOS build and no mirror repository.

**Prefer the workflow.** It builds the installer on `windows-latest` from the
pinned commit and gates it. Use this skill to check the same build on your own
Windows machine before the release, or to reproduce a Windows report.

## Preconditions

- **Run on Windows.** NSIS packaging from macOS or Linux needs Wine; don't.
- **Node 24+** and **pnpm 10.33.0** (`package.json`). If `corepack enable`
  fails with EPERM, put a `pnpm.cmd` shim (`@echo off` / `corepack pnpm %*`) on
  PATH: `package:win` calls bare `pnpm`.

## 1. Build

```powershell
pnpm install --frozen-lockfile
pnpm typecheck
pnpm package:win
```

Output in `release/`: `DmzBot-<version>-setup.exe` and `win-unpacked/`.

## 2. Verify the package

```powershell
Test-Path release\win-unpacked\resources\server\index.js   # must be True
Test-Path release\win-unpacked\resources\ui\index.html     # must be True
Test-Path release\win-unpacked\resources\app-update.yml    # must be False
pnpm test:packaged-server
```

- Missing `server/index.js` → the "Couldn't start the bot server" page.
- Missing `ui/index.html` → a black window.
- An `app-update.yml` means an update source got configured: this build has
  none (`UPDATE_SOURCE` is `none`, `electron-builder.yml` has `publish: null`),
  and the release workflow refuses it.

## 3. Smoke-test the installer

Install with throwaway data and confirm:

1. It installs per-user with no UAC prompt and launches.
2. The chat window renders (not the error page). Server logs land in
   `%APPDATA%\DmzBot\logs\server.log`.
3. **About** shows the version in `package.json`.
4. No update popup appears: the app is in the `manual` update state.

## Known: the build is unsigned

No certificate is configured, so SmartScreen shows "unknown publisher" and
users click **More info → Run anyway**. The release notes say so.

If signing is added later (change 2026-12-12-09), it goes under
`win.signtoolOptions` or `win.azureSignOptions` in `electron-builder.yml`.
`publisherName` is set only on a really signed build.
