# Metrics: a page with your week, counted

## Intent

Dayline's expanded view is a dashboard of your work right now. Metrics adds a quiet, secondary page with **your week,
counted**: what you finished, the reviews you gave, what is open on you, and what you have let sit. It is for **you**, a
weekly look back, not a report for a manager or a team.

The app's placement rule, set while designing this page:

> The top area is the board, because that is the app's goal: a dashboard. Secondary actions go at the bottom.

So Metrics opens from the **footer, next to Standup**. Standup is your week summarised; Metrics is your week counted. The two
must never disagree: every number here uses Standup's meaning of "yours" and "done".

## Goals

- A Metrics button in the expanded view's footer, right after Standup, before the footer's divider. It opens the Metrics page,
  which **takes the whole window** the way Settings does (header, command bar, board and footer all give way to it). Esc or
  the page's back arrow returns to the board, as it was.
- The page shows **this week** (the week bar's week: its first day up to now), from data Dayline already loads. No new GitHub
  requests beyond what Standup already makes.
- It looks like it belongs: the app's tokens and type, Octicons only, light and dark, and the hatched weekend style of the week
  bar.

## Non-goals

- No comparison with earlier weeks, no trends, no month view: Dayline only holds the current week. Loading more history is a
  separate decision with a real API cost.
- No time-to-merge or cycle time: Dayline does not load when items or pull requests were opened.
- No sprint progress, points or estimates on this page.
- Not in the mini "Your day" view. Not for other people or the whole team.
- The command bar's filters do not apply to Metrics: it always counts your own work.

## Anti-goals

- A page that reads like a performance review. No scores, no grades, no red for "low" weeks. Status colours appear only on
  pull-request states that are genuinely failing, passing or need you, each with an Octicon and a word.
- A number that disagrees with Standup for the same week.
- Counting other people's work as yours: a teammate's stale pull request must never show as something you let sit.
- Charts that need a legend to be read, or that colour text.
- Hover tooltips. A bar's value shows on the bar itself (see Charts).

## Approaches considered

Where the button lives, all mocked up on the real app:

- **A. A third view in the command bar, `Board | Table | Metrics`, with ⌘3.** The bar's filters would narrow the numbers for
  free. Rejected: it puts a secondary page in the top area, which is for the board.
- **B. A chart icon in the header, by the settings gear.** Rejected for the same reason, and it is the easiest to miss.
- **C. A footer button next to Standup. Chosen.** It keeps the top for the dashboard and pairs Metrics with Standup.

What counts as "yours":

- **Everything Dayline shows you** (assigned, opened, review requested, mentioned). Rejected: bigger numbers, but Finished
  would disagree with Standup and Untouched would fill with work you cannot act on.
- **Standup's rule: issues assigned to you, pull requests you opened. Chosen.** One meaning of "yours" and "done" across the
  app. Work you do for others is counted where it belongs, in Reviews given.

## The page

Layout (illustrative numbers):

```
←  This week  Mon 14 – Sun 20 December
┌ Finished ─────┐ ┌ Reviews given ┐ ┌ Open on you ──┐ ┌ ⚠ Untouched for a week ┐
│ 41            │ │ 29            │ │ 18            │ │ 6                       │
│ 30 pull requests merged · 11 issues closed       … │ open, no change in 7+ days
┌ Finished per day ───── Peak Thu, 12 ┐ ┌ Reviews given per day ── Peak Wed and Thu, 9 ┐
│ ▂ ▁ ▆ █ ▅ ▨ ▫   (weekend hatched)   │ │ ...                                           │
┌ Your open pull requests ───── 7 ┐ ┌ Where it went ── finished, by repository ┐
│ ⊗ Checks failing            5   │ │ mobile-app    ██████████████  30           │
│ ✓ Checks passing            2   │ │ dayline       █████           10           │
│ ⚠ Changes requested         1   │ │ design-system ▏                1           │
│ ◷ Waiting for review        2   │ │                                            │
⟲ From what Dayline has loaded, since Monday 14 December.
```

### The numbers, exactly

"Yours" is Standup's rule: **issues assigned to you, and pull requests you opened** (`reasons` includes `assigned` for an
issue, `created` for a pull request). "This week" runs from the week bar's first day (Monday or Sunday, per the setting),
local time, up to now: the same first day and `now` Standup passes to `doneThisWeek`.

| Tile / list | Counts |
|---|---|
| **Finished** | Exactly `doneThisWeek(items, weekStart, now)` from `src/rules/recap.ts`: your issues closed as completed and your pull requests merged this week, a merged pull request that closed one of those issues counted once, through the issue. Sub-line: "N pull requests merged · N issues closed". |
| **Reviews given** | The days you reviewed each pull request this week, from `submittedDates` (or `submittedAt` for caches from before it was kept): one per pull request per day, as Standup's per-day lines count them, so three reviews of one pull request on one day count once. Sub-line: "on N pull requests". |
| **Open on you** | Your open items: open issues assigned to you, and your open pull requests. Sub-line: "N pull requests · N issues". |
| **Untouched for a week** | Of Open on you, those whose `updatedAt` is more than 7 days before now. Sub-line: "open, no change in 7+ days". The only tile with a status icon (Octicon `alert` in `--due`). |
| **Finished per day** | Finished, per local day of this week, by `closedAt`. |
| **Reviews given per day** | Reviews given, per local day of this week. |
| **Your open pull requests** | Your open pull requests, by their own pull signal (`pulls[0]`): checks failing, checks passing, checks running (`pending`), changes requested, waiting for review (out of draft, not approved, no changes requested: Standup's `waitingOnReview` rule), draft. A pull request can be in a checks row and a review row at once; the heading shows the number of open pull requests. Rows with zero are left out; with none open, the list says "None open". |
| **Where it went** | Finished, by repository (the name after the slash), most first, the top five, then "N in other repositories" as one line. |

### Charts

- One series each, one colour (`--ac`), so no legend. Bars are thin with 4px rounded tops, anchored to a baseline; the grid is
  recessive (`--line`), axis numbers in `--fa`.
- Days follow the week bar: its first day, and the weekend only when the week bar shows it. Weekend bars are hatched the way
  the week bar's weekend days are (`repeating-linear-gradient(135deg, …)`). If the weekend is hidden but work was finished on
  it, the tiles still count it, and the chart's heading says "+N on the weekend".
- Labels are selective: the peak and today get their number above the bar. Each bar is focusable with an accessible name
  ("Thursday 17: 12 finished"); focused or hovered, its number shows above it in place, not as a floating tooltip. The
  heading's right side names the peak ("Peak Thu, 12"; ties: "Peak Wed and Thu, 9"; nothing yet: no peak).
- Days still to come this week show an empty slot with their day name in `--fa`.
- A visually hidden table carries the same numbers for screen readers.

### States

- **Opening the page** calls the same `week.load()` Standup uses, which reaches back to the week's first day if the last fetch
  did not. While `week.loading` or before the first fetch (`week.data` is null), the tiles and charts show the app's skeleton
  bones, never zeros.
- **`week.failed`**: the page shows what it has and the note says the earlier days could not be loaded, with Retry.
- **A quiet week** (nothing finished, no reviews): the tiles show 0 calmly, the charts their empty baseline, and the header
  line says "A quiet week so far". No red, no apology.
- **Offline**: the numbers are from the last fetch; the note adds "as of <time>".

## Decisions

- **Placement:** footer, after Standup, before the divider: the Octicon `graph` and "Metrics", styled exactly like Standup
  (quiet grey, no selected state: the page covers the footer, so one would never be seen).
- **Takes the whole window** like Settings (`view` becomes `'metrics'`), with a back arrow at the start of its header line.
  Esc returns to the board. Like Settings, it is not saved: hiding and showing the window keeps it, a relaunch opens on the
  board. (My call: the same rule as Settings, so the two pages behave alike.)
- **Always your own work**, by Standup's rule; the command bar's filters do not apply.
- **No new fetching.** Metrics reads `week.data`, the source Standup reads.
- **Browsing a past day** does not change Metrics: it is always this week. The past day stays selected for when you return.
  (My call.)
- **Untouched for a week is not clickable in v1.** (My call.)
- **The note** at the page's foot says where the numbers come from: "From what Dayline has loaded, since <the week's first
  day>". The week's first day, not the fetch's coverage date: `week.load()` guarantees the week is covered. (My call.)
- **No new shortcut.** The shortcuts list's "Esc: Close or go back, then hide" already covers leaving Metrics. (My call.)

## Revision: direction D (20 December)

After the first build, the user asked for something more eye-catching yet useful to engineers, shared four reference
mockups, and chose direction D from four mocked-up directions (A hero, B pulse tiles, C week strip, D the mix).
What D changes:

- **Tiles:** each carries a tinted round badge (Finished green, Reviews and Open accent, Untouched amber), and the
  week drawn small under it: day bars for Finished and Reviews, a share bar for Open (pull requests against issues)
  and for Untouched ("of N open").
- **Charts:** every day's number above its bar; past days quieter, today and the chosen day in the full accent; a
  "Peak Thu, 46" pill. Each past day is a button: clicking it, or the arrow keys, reads it out in a line above the
  chart (today until then). No tooltips. Finished bars stack pull requests merged under issues closed.
- **Where it went** is a table: repository, PRs merged, issues closed, total with a bar.
- **Your open pull requests** is split two ways, each a bar and its counts: checks (failing, passing, running) and
  review (changes requested, approved, waiting, draft).
- **Latest this week:** your last five merges, closes and reviews, newest first. Only each row's "repo #n" chip
  opens GitHub, as Standup's chips do; Dayline has no way yet to show a card from an earlier day.
- Text wraps instead of being cut short; the layout suite checks 820, 960 (with long two-digit text) and 1100.

Left out on purpose: previous weeks and week-over-week changes (the user kept them out to spare GitHub's rate
limit; a later piece of work), and the references' sidebar, search, share, export and range pickers.

## Layout

- The page fills the window: its header line stays at the top, the content scrolls under it.
- At the expanded view's minimum size (820×520), the four tiles sit in a 2×2 grid and the two chart cards and two list cards
  each stack to one column; from 960px wide the tiles are one row of four and the cards two columns. No text is clipped and
  no focus ring is cut off.
- Tile numbers use tabular figures.

## What is left to the builder

- Component structure and names; the pure counting function is expected in `src/rules/metrics.ts`, from `RecapData`, the
  week's first day, whether the weekend shows, and `now`, to the numbers, reusing `doneThisWeek` and unit-tested on its own.
- Exact spacing, within the app's 8px rhythm and existing tokens.
- How the bones look, reusing the existing skeleton.

## Testing expectations

- The counting function: each number above, including: Finished equals `doneThisWeek` for the same input; a teammate's open
  pull request and an issue you were only mentioned on are not counted; week starts on Sunday; the weekend hidden; issues
  closed as not planned; caches without `submittedDates`; local days across time zones; an empty week.
- The page: tiles, charts (peak and today labels, hatched weekend, future days), the pull-request rows, "other repositories",
  the note's forms, loading and failed states, Esc and back.
- The footer button: after Standup, before the divider.
- Theme rules: chart bars use `--ac`, weekend bars hatched, text in text tokens. Layout suite: the page at 820×520 and
  1100×720 with nothing overlapping or clipped.
