# Changesets

A pull request that changes what Dayline does adds a changeset: run `npx changeset`, choose patch (a fix) or minor
(something new), and write one line for the release notes, as a user would read it. A change that ships nothing (tests,
docs, tooling) adds an empty one: `npx changeset --empty`. CI checks that each pull request has one.

On `main`, the Version Packages pull request gathers them: merging it raises the version in `package.json`,
`src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, writes `CHANGELOG.md`, and the release workflow builds and
publishes that version.
