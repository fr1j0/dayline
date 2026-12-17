# Dayline

Your own GitHub Projects work in the macOS menu bar. Dayline is a read-only Tauri 2 app (React and TypeScript). It shows the issues and pull requests assigned to you, plus the reviews asked of you, in three lanes: Next, In progress and Done. A brief at the top says where to start. Expanded, it shows the whole board of your projects once you remove the Mine filter, and Standup reads your week back as a script for the daily standup. It refreshes every 5 minutes, when the dropdown opens, and on request. Press ⌘⇧M to open it from anywhere.

## Install

Download the latest `Dayline_<version>.dmg` from [Releases](../../releases) and drag Dayline to Applications. It runs on Apple silicon and Intel Macs. Builds are not signed with an Apple Developer ID yet, so macOS stops the first launch: right-click Dayline in Applications and choose Open, or run `xattr -dr com.apple.quarantine /Applications/Dayline.app`. `SHA256SUMS` beside each release checks the download, and each file carries a GitHub build attestation (`gh attestation verify <file> --repo <owner>/dayline`).

It talks only to the GitHub GraphQL API (`api.github.com/graphql`) and never changes anything on GitHub.

## Run and build

You need Node, Rust (through rustup) and the Xcode command-line tools.

```sh
npm install
npm run tauri dev     # the app, with hot reload
npm run tauri build   # a release build under src-tauri/target/release/bundle
```

Checks:

```sh
npm test              # Vitest
npm run typecheck     # the app, plus the Vite and Vitest configs and the layout guard
npm run test:layout   # nothing moves unless the user moved it: anchor rects in headless Chromium, no screenshots
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
```

`test:layout` runs on macOS only. It builds the dev preview (invented data, no network) and drives it on a fake clock in Chromium's headless shell, at 1x and 2x, in both themes. It expects the headless shell revision that the pinned `playwright-core` was released with (1248 for 1.64.0): install it once with `npx playwright-core install chromium-headless-shell`, or point `LAYOUT_BROWSER` at a Chromium binary.

## The token

On first launch Dayline asks for a GitHub token. Paste a classic token with the `repo` and `read:project` scopes, or take the one the GitHub CLI (`gh`) already holds. The token is kept only in the macOS Keychain, under service `dayline` and account `github`. It never goes into the settings, the cache or the logs. Signing out deletes it from the Keychain, along with the cached data.

## Releases

Each pull request that changes the app adds a changeset (`npx changeset`; `npx changeset --empty` when it ships nothing), and CI checks for one. On `main`, a Version Packages pull request gathers them; merging it raises the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` and writes `CHANGELOG.md`. The release workflow then builds a universal app on GitHub's macOS runner and publishes it as release `v<version>`. See `.changeset/README.md`.
