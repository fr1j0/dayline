# Working on Dayline

Dayline is a Tauri 2 app: React and TypeScript in front, a small Rust shell behind.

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
npm run lint          # ESLint: hooks and TypeScript mistakes, no style rules
npm run test:layout   # nothing moves unless the user moved it: anchor rects in headless Chromium, no screenshots
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
```

CI runs them all on each pull request, except that the Rust checks and `test:layout` are skipped when no file they depend on changed (`scripts/mac-checks.mjs`). `test:layout` runs on macOS only, and wants a machine that is not busy compiling. It builds the dev preview (invented data, no network) and drives it on a fake clock in Chromium's headless shell, at 1x and 2x, in both themes, all four at once (`npm run test:layout -- --theme=dark --scale=2` runs one). It expects the headless shell revision that the pinned `playwright-core` was released with (1248 for 1.64.0): install it once with `npx playwright-core install chromium-headless-shell`, or point `LAYOUT_BROWSER` at a Chromium binary.

## Releases

Each pull request that changes the app adds a changeset (`npx changeset`; `npx changeset --empty` when it ships nothing), and CI checks for one. On `main`, a Version Packages pull request gathers them; merging it raises the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` and writes `CHANGELOG.md`. The release workflow then builds a universal app on GitHub's macOS runner and publishes it as release `v<version>`. See `.changeset/README.md`.

The last step updates the Homebrew cask in [`fr1j0/homebrew-dayline`](https://github.com/fr1j0/homebrew-dayline) from `packaging/dayline.rb`. It needs the `TAP_PUSH_TOKEN` secret, a fine-grained token with write access to that repository's contents, and is skipped without it. To update the cask by hand, take the zip's checksum from the release's `SHA256SUMS`:

```sh
node scripts/render-cask.mjs <version> <sha256> > ../homebrew-dayline/Casks/dayline.rb
```

### Signing with an Apple Developer ID

A release is signed and notarized when all five of these secrets are set, and unsigned when none is. With only some, or when the signed app fails macOS's own checks, it stops before publishing.

| Secret | What it holds |
|---|---|
| `APPLE_CERTIFICATE` | The Developer ID Application certificate with its private key, exported from Keychain Access as a `.p12`, in base64 |
| `APPLE_CERTIFICATE_PASSWORD` | The password chosen for that export |
| `APPLE_API_ISSUER` | The Issuer ID, above the list of keys in App Store Connect (Users and Access, Integrations) |
| `APPLE_API_KEY` | The Key ID of a team key there with Developer access |
| `APPLE_API_KEY_P8` | The contents of that key's `.p8` file, which can be downloaded only once |

To release without them for a while, as when Apple refuses to notarize, set the repository variable `APPLE_SIGNING` to
`off`: the release is unsigned, a pre-release, and says how to open it. Delete the variable to sign again.

After the first signed release, take the `xattr` step out of the README. The Homebrew cask and the release notes leave it out by themselves.
