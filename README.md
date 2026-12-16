# Dayline

Your own GitHub Projects work in the macOS menu bar. Dayline is a read-only Tauri 2 app (React and TypeScript). It shows the issues and pull requests assigned to you, plus the reviews asked of you, in three lanes: Next, In progress and Done. A brief at the top says where to start. It refreshes every 5 minutes, when the dropdown opens, and on request. Press ⌘⇧M to open it from anywhere.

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
