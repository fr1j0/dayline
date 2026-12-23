<div align="center">

<img src="docs/images/icon.png" alt="" width="112">

<h1>Dayline</h1>

**Your GitHub Projects work, one click away in the Mac menu bar.**

Every issue, pull request and review that's yours, from every project, on one calm board.

<a href="https://github.com/fr1j0/dayline/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/fr1j0/dayline?include_prereleases&style=flat-square&color=4255CB&label=release"></a>
<img alt="macOS 13 or later" src="https://img.shields.io/badge/macOS-13%2B-1B2230?style=flat-square">
<img alt="Apple silicon and Intel" src="https://img.shields.io/badge/Apple_silicon_%2B_Intel-1B2230?style=flat-square">
<a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache_2.0-1B2230?style=flat-square"></a>

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.webp">
  <img src="docs/images/board-light.webp" alt="Dayline expanded from the menu bar: a board with Next, In progress and Done this week, one card opened in place">
</picture>

## Install

```sh
brew tap fr1j0/dayline
brew trust fr1j0/dayline
brew install --cask dayline
xattr -dr com.apple.quarantine /Applications/Dayline.app
```

The last line is there because Dayline isn't signed with an Apple Developer ID yet, and macOS blocks unsigned apps. Prefer a download? Get the `.dmg` from [Releases](https://github.com/fr1j0/dayline/releases), drag Dayline to Applications, then run that same line.

Dayline needs macOS 13 or later.

Open Dayline and sign in with your [GitHub token](#your-token). After that, <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>M</kbd> opens it from anywhere.

## A glance is enough

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/menu-bar-dark.webp">
  <img src="docs/images/menu-bar-light.webp" alt="The menu bar dropdown: Next, In progress and Done today, with a failing check, a review request and late work first">
</picture>

Click the icon and see what's next, what's moving and what you finished today. Failing checks, reviews asked of you and late work come first, and a small button on Next and In progress counts what needs you there: press it and everything else fades back. A red dot on the icon tells you when something needs you, so you can leave it closed the rest of the time.

Clicks stay in the app. A card opens a preview beside it with its description, plan and pull requests; only the GitHub icon leaves for the browser.

## The whole board when you want it

Press <kbd>E</kbd> and the dropdown grows into the board at the top of this page.

- **Every project together.** No more opening five boards to find your own work.
- **Open a card where it is.** A click unfolds it in place: the start of its description, its due date, its pull requests and who's on it. Another click or <kbd>Esc</kbd> folds it again.
- **Big issues stay small.** An issue with 14 sub-issues is one card with a progress bar, and its column comes from the real state of its sub-issues.
- **Bugs on top,** in every column.
- **Yours, or everyone's.** Remove the Mine filter to see the full board of your projects.
- **Any day.** Step back through the week to see what you finished when. Your week can start on Sunday and show the weekend, if that's how you work.

Prefer rows? <kbd>⌘</kbd> <kbd>2</kbd> turns it into a table you can sort. Click a row and its details open right under it, sub-issues included. The filters you use most can be saved as views, one chip in the command bar away.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/table-dark.webp">
  <img src="docs/images/table-light.webp" alt="The table view: the same work in rows, with status, size, priority, target date and checks">
</picture>

## Standup, already written

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/standup-dark.webp">
  <img src="docs/images/standup-light.webp" alt="Standup: the week day by day, in sentences, shown as a teleprompter">
</picture>

<kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>S</kbd> turns your week into a script you can read out, with a teleprompter, a timer and a copy button. It's put together from what you closed, merged and reviewed. No AI, nothing made up.

## See how your week flows

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.webp">
  <img src="docs/images/flow-light.webp" alt="Flow: this week's throughput, pull request cycle time, review time and work in progress, with charts and your open pull requests">
</picture>

**Flow**, in the footer, shows how much you finished, how long your pull requests and reviews took, and what has gone stale. It compares this week with your own previous four, and with nobody else's. Switch it to **Team** to see how you and your teammates review each other in one repository, and what waits for a review now: it ranks nobody.

## Made for the keyboard

| Keys | |
| --- | --- |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>M</kbd> | Open Dayline from any app |
| <kbd>⌘</kbd> <kbd>K</kbd> | Filter, or jump to anything |
| <kbd>E</kbd> | Expand or collapse |
| <kbd>J</kbd> <kbd>K</kbd> | Next and previous card |
| <kbd>[</kbd> <kbd>]</kbd> | Another day |
| <kbd>⌘</kbd> <kbd>1</kbd> / <kbd>⌘</kbd> <kbd>2</kbd> | Board or table |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>S</kbd> | Standup |
| <kbd>⌥</kbd> <kbd>1</kbd>–<kbd>9</kbd> | Apply a saved view |
| <kbd>⌘</kbd> <kbd>R</kbd> | Sync |

<kbd>?</kbd>, or the question mark in the footer, lists the rest.

## Look, don't touch

Dayline is read-only: it never changes anything on GitHub. It talks to GitHub and nobody else, with no server, no account and no tracking. Your token stays in the macOS Keychain, and signing out deletes it along with the cached data.

## Your token

If you use the [GitHub CLI](https://cli.github.com), let it read projects and Dayline can use its token:

```sh
gh auth refresh -s read:project
```

Otherwise, paste a [classic token](https://github.com/settings/tokens) with the `repo` and `read:project` scopes. If your organization uses single sign-on, authorize the token for it under **Configure SSO**.

## Update

Dayline updates itself. When a new version is out, the version at the bottom right of the board becomes **Update to …**: it shows what's new and installs the update after checking its signature, then restarts. Settings › Updates can check now or turn automatic checks off.

On a version before 0.9.0, update once with Homebrew to get there:

```sh
brew upgrade --cask dayline
xattr -dr com.apple.quarantine /Applications/Dayline.app
```

## Build it yourself

Dayline is built with Tauri 2, React and TypeScript. [Working on Dayline](docs/development.md) covers running it, the checks and releases.

## License

Dayline is licensed under [Apache-2.0](LICENSE). The name "Dayline" and its icon are not: see [TRADEMARK.md](TRADEMARK.md).

GitHub is a trademark of GitHub, Inc. Dayline is an independent project, not affiliated with or endorsed by GitHub.
