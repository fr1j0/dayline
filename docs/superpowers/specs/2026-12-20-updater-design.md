# Updates inside Dayline: design

## Why

Every release today means leaving the app: `brew upgrade --cask`, then `xattr -dr com.apple.quarantine`, then reopening.
Dayline should tell you a new version is out and install it itself, safely.

## Goals

- Dayline finds a newer release on its own and offers it, quietly.
- One click installs it and restarts Dayline; the board, settings, token and cache stay as they are.
- A download is installed only if its signature checks out against the public key built into the app.
- No quarantine step: the app downloads the update itself, so macOS does not mark it.
- No Keychain prompt after an update: every release is signed with the same certificate, so the Keychain's "Always
  Allow" for the GitHub token still holds for the new version.

## Non-goals

- Apple Developer ID signing or notarisation (a separate, paid step that would also lift the quarantine block for new
  installs).
- Silent, unasked installs. Dayline offers; you choose when.
- Windows or Linux builds.
- Rolling back to an older version from inside the app.

## Anti-goals

- Anything that could install code that the release workflow did not build and sign.
- A banner, badge or dialog that interrupts work. Nothing changes on the board except the version label.
- Counting against the GitHub API rate limit.

## What you see (approved mockup)

- **Footer:** while an update is available, the version label at the right end of the board's footer ("v0.8.0")
  becomes a small accent pill, "↑ Update to 0.8.1". Otherwise the footer is unchanged. Nothing else on the board
  changes.
- **Update panel:** clicking the pill opens a panel above the footer:
  - "Dayline 0.8.1" and "you have 0.8.0";
  - **What's new**: that version's changelog lines;
  - a line saying the download is signed and checked before it installs;
  - **Later** and **Install and restart**.
- **Downloading:** the panel shows a progress bar with "4.1 of 9.8 MB" and "Dayline restarts on its own when it's
  done. Your board and settings stay as they are.", with **Cancel**.
- **Errors:** a failed check is silent (the next one tries again). A failed download or a bad signature says so in the
  panel ("The update couldn't be installed. Dayline is unchanged.") with **Try again**.
- **Later** hides the pill until a newer version than the one dismissed comes out.
- **Settings:** an Updates section with "Check for updates automatically" (on by default), "Check now", and the result
  of the last check ("You're on the latest version" / "0.8.1 is available").
- No tooltips; Octicons only (`arrow-up`); focus rings whole; works in both themes.

## How it works

- **Plugin:** Tauri's official updater plugin (`tauri-plugin-updater`, `@tauri-apps/plugin-updater`). It fetches the
  update manifest and the archive from Rust, verifies the minisign signature with the public key in
  `tauri.conf.json`, and replaces the app bundle.
- **Restart:** a new `app_restart` command beside the existing `app_quit`, calling `app.restart()`, instead of adding
  the process plugin.
- **Permissions:** the dropdown capability gains only `updater:allow-check`, `updater:allow-download-and-install` and
  `allow-app-restart`.
- **When it checks:** at launch, then every 6 hours while running, when "automatically" is on; and on "Check now".
  One request to a fixed URL on github.com, not the API, so the rate limit is untouched.
- **Manifest address:** `https://github.com/fr1j0/dayline/releases/download/updates/latest.json`, a fixed `updates`
  release that each release overwrites. Versioned releases stay pre-releases, as now.
- **Release workflow:** builds with `createUpdaterArtifacts`, so Tauri also makes `Dayline.app.tar.gz` and its `.sig`
  using the `TAURI_SIGNING_PRIVATE_KEY` secret. It uploads both to the versioned release, writes `latest.json` from them
  (the version, that version's changelog lines as notes, the date, and the same universal archive for `darwin-aarch64`
  and `darwin-x86_64`), and uploads it to the `updates` release, creating that release once if missing.
- **A stable signature:** today the app is only ad-hoc signed, so each build's signature is a fingerprint of that build,
  and the Keychain asks for the token again after every update. The release workflow signs with a self-signed
  code-signing certificate instead, through Tauri's own signing (`APPLE_CERTIFICATE`,
  `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`), with no notarisation. The Keychain then sees every version
  as the same app. Without the secrets the build falls back to ad-hoc signing, as today, with a warning.
- **Homebrew:** the cask gains `auto_updates true`, so `brew upgrade` leaves an app that updates itself alone.
- **Settings:** two stored fields, `updates.auto` (true) and `updates.skipped` (the version dismissed with Later, or
  null).

## One-time steps for the owner

The private key never passes through Claude. The owner runs, once:

1. `npx tauri signer generate -w ~/.tauri/dayline.key`, choosing a password.
2. `gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/dayline.key` and
   `gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, in fr1j0/dayline.
3. Creates a self-signed code-signing certificate named "Dayline" (Keychain Access › Certificate Assistant › Create a
   Certificate, type Code Signing), exports it with its key as a `.p12` with a password, and sets
   `APPLE_CERTIFICATE` (the `.p12` in base64), `APPLE_CERTIFICATE_PASSWORD` and `APPLE_SIGNING_IDENTITY` ("Dayline")
   the same way.
4. Gives Claude the public key (`~/.tauri/dayline.key.pub`), which goes into `tauri.conf.json`. Public by design.

## Rollout

- The first version with the updater still has to be installed with `brew upgrade` once, and the first signed version
  asks for the Keychain one last time: "Always Allow" then holds for good.
- The first version with the updater still has to be installed with `brew upgrade` once. From then on, updates come
  from inside the app.
- If the secret is missing, the release still publishes as today, with a warning and no `latest.json`, the way the
  Homebrew step already behaves without its token.

## Approaches considered

- **A. Proper in-app updater, signed (chosen):** the right shape, updates can't be tampered with and need no
  quarantine step. Costs a key and workflow changes.
- **B. Run Homebrew from inside the app:** no key, but only for Homebrew installs, and it means running shell commands
  from the app.
- **C. Notify only:** the smallest, but you still upgrade by hand.

## Left to the builder

- How the update state is held (a small hook beside the existing state hooks), as long as it can be tested without
  Tauri.
- The exact copy of the error and Settings lines, within the tone above.
- The layout check: the pill and panel inside the window at 820×520, focus rings whole, nothing overlapping.
