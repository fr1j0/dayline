# Flow (was Metrics): an engineering view

Status: design, approved in conversation 2026-12-21 (mockup approved; approach A chosen).
Second round, same day, after the owner tried it on a real account with one very busy week: this document now describes that version.
Mockups: `assets/2026-12-21-metrics-engineering-mockup-v2.png` (the page), and for the cycle times
`assets/2026-12-21-metrics-engineering-cycle-grid.png` and `…-cycle-map.png`; each has its source beside it.
(`…-mockup.png` is the first round, replaced.)
The page was called Metrics until the end of this work, and still is in the code, its files, the settings and the preview
(`view=metrics`); the mockups show the old name. A person sees Flow: the footer's button, with the `pulse` icon, and the page's
heading.

## Why

The Metrics page, as it was, counts things: finished, reviews given, open, untouched, then
shows the same counts again as per-day bars, a by-repository table, a kind-of-work bar
and a who-you-reviewed-for list. The owner's words: it fills the space available, "eye
candy", a generic dashboard rather than a technical view. "Finished 7" appears three
times.

The new page is an engineer's instrument panel for **your own week**: how much moved,
**how fast** it moved, **what is stuck**, and **whether that is normal for you**. Every
number earns its place by being comparable to your own usual, or by pointing at
something you can act on.

## Goals

- Four headline measures, each defined on the page, each compared with your usual:
  throughput, PR cycle time, review time, work in progress.
- Show distribution and staleness, not only totals: cycle time per pull request, open
  work by age.
- Two actionable tables: your open pull requests (what each is waiting on), and the
  review requests sent to you this week (how fast you answered).
- A 5-week trend of finished work.
- Works for every team: everything is in **weeks** (the user's week setting: Monday or
  Sunday start). Nothing depends on sprints or project iterations; many teams have none.

## Non-goals

- The Week / Sprint / 4 weeks switch shown in the mockup's corner: dropped.
- Sprint mode in this version. It follows as its own change (see Follow-up); this
  version is always "This week", which every team gets.
- Any other period picker, date range, export or sharing.
- Team or organisation metrics.

## Anti-goals (a failure even if it works)

- Comparing the user with other people, or ranking anyone. The only baseline is the
  user's own previous weeks. (The current "You reviewed for" list goes; reviewers and
  authors appear only as the person a pull request is waiting on.)
- Red as a judgment of the person. Worse-than-usual is amber; red is kept for failing
  checks, as everywhere in Dayline.
- Numbers that repeat. Each figure appears once on the page, with one exception the owner chose: the strip's small
  weekly bars repeat the totals of Finished per week.
- Filler: a card that exists because there was room.
- Making the board's regular refresh slower or heavier.

## Constraints

- Standing UI rules: octicons only, no hover tooltips, nothing clipped or misaligned
  (focus rings included), fintech tone, cards snap to the four tile columns, the main
  board is not touched.
- Light and dark themes, from the existing tokens in `src/ui/theme.css`.
- Invented data only in fixtures, previews and tests (privacy test).
- Existing token scopes (classic `repo` + `read:project`). No new scope is needed; `read:org` is used when there.
  Without it GitHub refuses any query that reads a team's fields, so the three searches that do are asked once more
  without them: a team asked is then `A team` in the menu (`team` in settings).

## Approaches considered

- **A: fetch history when Flow opens (chosen).** Opening the page runs one extra
  GitHub request for the previous 4 weeks plus this week. Cached ~30 minutes. The board's
  refresh is unchanged. Cost: a loading state on first open.
- **B: widen every board refresh to 5 weeks.** Instant page, but every refresh all day
  carries 5 weeks of extra data for a page opened occasionally. Rejected.
- **C: record weekly summaries locally.** No extra fetch, but comparisons are empty for
  the first month, lost on a new Mac, and per-pull-request distributions are impossible.
  Rejected.

## What the page shows

Header: back button, "Flow", "This week" and its dates, "compared with your previous 4
weeks", the repositories counted, Esc. One line: the dates give way first, then the menu's label. Footer: when the data was fetched, and one line of definitions ("Medians
over merged pull requests and submitted reviews; usual is the median of your previous 4
weeks.").

**It fits the window.** From 960 wide and 880 high nothing scrolls but the rows of the two tables. The strip and Your
open pull requests keep their own height; the two rows of charts share what is left, from the least their labels need
(the lower one: four whole review requests) up to 284px and 340px. Taller windows leave the end empty; shorter or
narrower ones scroll, to the last panel and no further. So does a window at the least height while the footer has more
than its one line to say (offline, lists cut short, a history that could not be read again). Charts are drawn anew for the room they get, never scaled:
lettering keeps its size, and a count scale takes fewer marks when low. The room comes from the page's layout alone (the
drawing lies over it), so a drawing never changes the room it is measured by. Each chart's table for screen readers sits
in a clipped box: a table alone takes no height and would hang below the page.

**Which repositories count.** People keep their own repositories next to their company's; a menu in the header holds the
page to some: `All repositories`, then each owner with anything in the history or the open work, and under each their
repositories, with how much of each the page can show, most first: merged and open pull requests, issues open or closed as
completed, review requests. An owner with only some ticked has a dash. While the menu is open nothing in it moves or goes,
and a repository that arrives is last among its owner's. An
owner ticked is all of theirs, later ones too; one repository unticked under it leaves the others, one by one. Several at
once; the last one off is all. The button says `All repositories`, the one name, or "2 selected". It holds for the whole
page: the history and the open work are narrowed by one function (`src/rules/scope.ts`) before anything is measured, and
nothing is fetched again. Kept in settings (`metricsScope`: `owner/*`, `owner/repo`; capitals do not matter, and what an owner covers is dropped); what was
chosen and has nothing now stays listed, with 0. Nothing left shows the empty states. No panel changes its height with
the choice: the strip's lines never wrap (what does not fit is left out, whole), both lists keep the room of
the rows all repositories would show, each chart that of its drawing, and only a section empty
even then is compact. Both lists go back to their top. The footer's notes on lists cut
short stay, as they are about what was read. The board is not touched.

Layout on the four-column grid, top to bottom (mockup order):

1. **Instrument strip** (one panel, four cells, spans 4). Each cell: the number, its
   change vs usual, one context line, and a small chart. Under the first three, **five
   weekly bars** with the value above and the week below, the week the number is about in
   the chart blue; a week without a value is a thin stub with "–" (0 for throughput). Where
   five full durations do not fit, all five show their largest unit only.
   **Never empty on a Monday**: while this week has no value, the number is last week's,
   marked "last week", without a change, and the context line says so ("0 so far this
   week", "median · none merged yet this week", "median · none reviewed yet this week").
   With nothing last week either: "—" and "nothing … yet".
   - **Throughput** — items finished this week; change vs usual; "usual N by Wed 10:00"
     (usual at the same point of the week, see Definitions).
   - **PR cycle time** — median opened → merged for your PRs merged this week; change vs
     usual; "median · usual … · p90 …".
   - **Review time** — median asked → your first review, for requests answered this
     week; change vs usual; "median · usual … · N reviews on M PRs".
   - **Work in progress** — open items on you now; "N stale" badge when any is 7d+
     without activity; "oldest Xd". No trend and no usual: past open counts are not
     knowable from what we fetch. Its chart is one bar split in active ("N active") and
     stale; none when nothing is open.
2. **Cycle time per merged PR** (spans 2) — a `Grid | Map` switch in its title line, Grid
   first; the choice is kept in settings (`cycleView`). **One scale of five shades** (`--heat-1` to `--heat-5`) serves
   both, with one legend that does not change with the view. Both have a row per week (4 previous
   + this week, "now"), fill the same box, and share one hidden table of the grid's counts.
   - **Grid**: columns `<15m`, `15m–1h`, `1–4h`, `4–12h`, `12h–1d`, `1–3d`, `3–7d`, `7d+`
     (lower bound in, upper out); each cell its count, shaded in five fixed steps by its
     share of the week (under 10%, 20%, 30%, 40%, and above), each with an ink of 4.5:1 or more.
   - **Map**: five filled bands in the same shades, as on a weather map, of how merges are spread over log time,
     blended softly between weeks. Each week is its share curve × √(its count / the busiest
     week's), and its peak is held to that same root times the busiest week's peak, so a few
     merges close together never outshine a busy week. Every merge reaches at least the
     faintest band. A short line marks each week's median. The axis spans the data with room for
     the shapes to close, and never starts under 1m.
3. **Open work by age** (spans 2) — your open items bucketed by time since last
   activity: <1d, 1–3d, 3–7d, 7–14d, 14d+; pull requests and issues stacked in their
   own colours (`--ch-pr`, `--ch-iss`), totals on top; the 7d+ buckets stand on a pale
   amber area marked "stale".
4. **Your open pull requests** (spans 4) — table: number + title, repository, age
   (since opened), size (+additions −deletions), checks, review state, waiting on.
   Newest first, until sorted otherwise. (Time since last activity had a column too; it nearly always repeated the age.) Three rows show; the rest scroll inside
   the panel under a fixed head. The total is beside the title (`100+` when the list was
   cut short).
5. **Finished per week** (spans 2) — 5 stacked bars (PRs merged, issues closed), totals
   on top, this week labelled "so far". The panel
   says that a PR that closes an issue counts as the issue. The only place the PR/issue split appears. No usual line (the
   strip carries the comparison).
6. **Review requests to you** (spans 2) — table for this week and still waiting: pull
   request, author, asked, you reviewed, turnaround; unanswered shows "waiting Xh"; turnaround amber when
   above your usual p90. The list fills its panel: four rows at the least, as many more as fit, and what is left over
   (less than a row) shared between them to the pixel, so none is cut and no gap stays; the rest scroll. It lies over the
   room the page leaves it, so more rows never make the panel taller. Fewer than fit keep their height, from the top. The total is beside the title (`500+` when what waits was cut
   short). Requests to you by name and to your teams, latest asked first.
   In place of an aside, a menu says **whose**: `All requests`, then `Me` and each team with a request, as many ticked at
   once as wanted, each with its count, most first; a request asked of two of your teams counts under both and shows once.
   `Me` is being asked by name, whatever teams were asked too. A team goes by its slug, or `org/slug` where two share one,
   in the line for a team without requests too.
   The button says `All requests`, the one name, or "2 selected"; unticking the last goes back to all. Those ticked come
   first when the menu opens, and nothing moves or goes while it is open. Kept in settings (`reviewFilter`: `me` and `org/slug`);
   a team without requests now stays chosen, with 0. The count, its cut mark and the rows follow; the panel's height, the
   sort and the strip's review time do not. Nobody asking: "Nobody asked you by name this week", "No requests to … this
   week", "No requests to these this week". No menu while there is no request at all.

**Both tables sort by any column.** Each header is a button with three steps: sorted its own way, the other
way round, and not at all; another column starts at its first. A small arrow marks the sorted one, its place kept in all, so
no header moves. Unsorted, as at first, there is no arrow: the open pull requests stand newest opened first and the review
requests newest asked first, which each table's caption tells a screen reader. The list goes back to its
top. Each table's choice is kept in settings (`openSort`, `reviewSort`; null for none). First ways: Pull request by number, highest
first; Repository, Author and Waiting on A–Z, "you" before any name; Age youngest first; Size (added + deleted) and
Turnaround largest first (one still waiting counts for how long it has waited); Checks failing, running, passing, none;
Review changes asked, none yet, requested, draft, approved; Asked latest first; You reviewed latest
first, not reviewed yet last either way. Equals: the newest pull request, or the request asked first, either way round.

**What leaves the app.** A pull request's number in either table opens it on GitHub, the same underlined number as in the
details of a row of the board's table (`PullLink`), its name saying the title too. The rest of the row does nothing. By
keyboard a number in a row out of sight comes into view, clear of the head.

In both tables a row is one line: long titles, repositories and names end in an ellipsis,
and every column shows down to the smallest window. A list that scrolls can be focused and
scrolled with the keyboard.

Removed: the four count tiles, both per-day charts, "Where it went", "Kind of work",
"You reviewed for", "Your open pull requests" bars.

## Definitions

- **Week**: the user's week rule (`weekStart`; weekend days count when anything happens
  on them, whether or not the week bar shows them). "This week" runs from its first day
  to now; the 4 previous weeks are whole weeks.
- **Finished / throughput**: the existing rule (`doneThisWeek` in `src/rules/recap.ts`):
  issues assigned to you closed as completed, plus pull requests you opened that merged
  and do not close one of those issues. Applied per week.
- **PR cycle time**: for a pull request you opened that merged: merged at − created at.
  Drafts count from creation (my call: "opened" means created; simple and matches
  GitHub's own "opened" wording).
- **Your teams' requests are yours**: code owners are asked as teams, so a request to a team you are on counts like one
  by name, whatever the board's own setting for team reviews says. Which teams those are is read with the history
  (`org/slug`: slugs repeat between organisations). That needs `read:org`, which a pasted token may lack; when any of it
  cannot be read, a request to any team counts, and the history still loads. A failure for the moment is tried once more,
  and after a second one the history is read again after 10 minutes, not 30.
- **What waits** is asked of the reviewers listed now, 100 at most. In a list with more, you and your teams are looked for in
  the pull request's own request events, and another team never stands in for yours. Requests up to your last counted
  review are answered; the wait runs from a later one, and without one nothing waits.
- **Review time**: for each request for **your** review (by name or through a team) on
  someone else's pull request: your first counted review after that request − the
  request time; with several open at once, the earliest. **Counted reviews**: approvals and change requests (dismissed later or
  not), and comment reviews
  you start; not a review whose comments are all replies in existing threads (a "+1"
  reply must not look like an instant review). A review submitted after the request was
  removed, or after the pull request closed, does not count. Re-requests start a new measurement. Requests removed before you
  reviewed are dropped. A request is counted in the week your review landed;
  unanswered ones appear only in the table, never in a median.
- **Median / p90**: over individual items, not over weekly values. "Usual" for cycle
  time and review time = median of the items of the previous 4 weeks pooled (whole
  weeks: medians do not grow with the week). The strip's weekly bars and the map's marks
  are each week's own median.
- **Usual throughput, at the same point**: for each of the previous 4 weeks, count what
  was finished from its first day up to the same offset into the week as now (Wednesday
  10:00 now → each earlier week up to its Wednesday 10:00); usual = the median of those 4
  counts. So Monday morning compares with Monday mornings, never with whole weeks.
- **Turnaround amber** (review table): above the p90 of the previous 4 weeks' review
  times pooled.
- **Change vs usual**: percentage, rounded. Green when better (more throughput, shorter
  times), amber when worse by more than 10%, grey within ±10%. Fewer than 3 items in this
  week, or fewer than 3 across the previous 4 weeks: show the value without a change
  ("too few to compare"). Nothing at all: "—".
- **Stale**: no activity for 7 days (the existing `untouched` rule). Age in "Open work by
  age" is time since last activity; age in the PR table is time since opened.
- **Waiting on** (open PR table): failing checks or changes requested → you; review
  requested with no review yet → the requested reviewers (first login, "+n"); approved
  → you (to merge); draft → you.
- **Durations** print as the two largest units: `1d 4h`, `3h 10m`, `45m`.

## Data (approach A)

- A new on-demand fetch, run when Flow opens if its cache is older than 30 minutes
  (and from the page's own retry). It covers the first day of the week 4 weeks back up
  to now, and returns:
  - your merged pull requests (author: you, merged in range; one search per week, each
    exactly that local week as UTC instants, so a busy week never pushes out the others): created, merged, repo,
    number, title;
  - your open pull requests: created, updated, additions, deletions, checks, review
    decision, draft, requested reviewers;
  - **what you answered**: pull requests you reviewed, active in range, with their requests to you or your teams, the
    removals, and your reviews;
  - **what waits**: open pull requests GitHub lists as waiting for your review, yours or a team's (`review-requested:@me`),
    with who is asked now and when. Asked by name: since the latest time you were; through teams: since the earliest of
    their latest requests; since it was opened when neither is known. When none of the teams asked is known as yours (a
    team nested in it may be), it stays, under the names asked. Drafts stay: GitHub asks all the same. One you answered,
    and not asked again since, is not listed twice; one a teammate answered is no longer listed by GitHub;
  - the teams you are on, in every organisation;
  - issues assigned to you closed in range: closed time, close reason, linked PRs (so
    the finished rule can be applied).
- GitHub GraphQL search, paginated: finished work 100 a page, up to 10 pages a search
  (GitHub's own 1,000 results); what you reviewed 25 a page, up to 4 pages; what waits
  for you 100 a page, up to 5; open pull requests 50 a page, up to 2.
  Once one search fails, none asks for a further page.
- **Cut-off history is said, not hidden**: when a cap, or GitHub's limit on a search, stops a list early, the fetch
  reports it and the footer says what is shown ("Showing part of your merged pull
  requests.", "Showing part of your closed issues."; for review requests, which are read from pull requests, "Showing review
  requests from your latest pull requests only.", "Showing part of the review requests waiting for you."). Lost access to a repository is not reported (nothing to say).
- Open work by age uses the board's current data (as today); it needs nothing new.
- Kept in memory only (not on disk); signing out clears it.

## States

- Loading (nothing to show yet: first open, or a new week): the existing skeleton, sized
  to the new layout. With an earlier history on the page (cache expired), the page and its
  scroll position stay, and the numbers change when the new history arrives.
- Failed: the page's existing failure line with Try again, gone while a retry runs; the
  board is unaffected.
- Partial (some history missing, e.g. a repository you lost access to): show what came
  back; no error.
- Quiet week (nothing at all): the strip shows "—" values and the charts their empty
  state; no fake zeros dressed as trends.

## Follow-up: sprint mode (separate change)

Flow will follow the board: when the board is scoped to a project whose iteration
field has a sprint covering today (`timeMode` in `src/rules/time.ts` already decides
this), the page shows this sprint against the previous 4 sprints, with sprint names on
the charts. Otherwise it stays weekly. Open there: sprints of different lengths, and a
project with fewer than 4 past sprints. Nothing in this version may assume weeks are the
only period where it costs little to avoid (keep the period a parameter of the rules).

## Left to the builder

- The exact GraphQL queries, page caps and how the fetch is wired beside `useMyWork`.
- Chart drawing (SVG in React, as the current charts), log-axis ticks.
- How the page reflows below four columns (the window's narrow sizes); the layout suite
  must hold at the sizes it already checks.
- Keyboard and screen-reader treatment of the charts, at least what the current charts
  offer (a table equivalent or labelled values).
- Test fixtures (invented people, repositories and times).
