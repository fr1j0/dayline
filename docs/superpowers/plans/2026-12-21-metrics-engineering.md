# Metrics: engineering view (week version) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Metrics page's count tiles and filler cards with the engineering view in the spec: four
compared measures, cycle-time and age charts, open-PR and review-request tables, finished per week.

**Architecture:** A new on-demand fetch (`fetchHistory`) brings 5 weeks of your merged PRs, closed issues, review
requests and open PRs, normalised to a small `MetricsHistory`. A hook caches it in memory for 30 minutes. Pure rules
(`engineeringMetrics`) turn history plus the board's open items into everything the page draws. The page is rebuilt
on those; the old `weekMetrics` / `MetricsChart` go.

**Tech Stack:** React 19 + TS, Vitest/jsdom (TZ Asia/Bangkok), Testing Library, GitHub GraphQL, Playwright layout
suite, Changesets.

**Spec:** `docs/superpowers/specs/2026-12-21-metrics-engineering-design.md` (mockup in `specs/assets/`).

## Global Constraints

- Always weeks, from the user's week rule (`weekStart`); nothing depends on sprints. Keep the period a parameter of the rules (sprint mode follows later).
- Octicons only; no hover tooltips (no `title` attributes); nothing clipped or misaligned, focus rings included; cards snap to the four tile columns; the main board is not touched.
- Light and dark themes from the tokens in `src/ui/theme.css`. Worse-than-usual is amber (`--due`), better is green (`--ok`), red (`--bad`) only for failing checks.
- Each figure appears once on the page. No mini bars in the strip.
- Invented data only in fixtures, previews and tests (`src/privacy.test.ts`).
- No new token scope. History is held in memory only; signing out clears it.
- Durations print as the two largest units: `1d 4h`, `3h 10m`, `45m`.
- Footer definitions line, verbatim: `Medians over merged pull requests and submitted reviews; usual is the median of your previous 4 weeks.`

## Review Focus

1. Monday morning: this week has 0–2 items; the strip must say "too few to compare" (grey), never amber. → Task 1 test "few items never judge".
2. Local midnight: a PR merged 23:30 Sunday local (16:30Z) belongs to the week before Monday. → Task 1 test "groups by local week".
3. Re-requested review, and a "+1" thread reply: two measurements; the reply never ends one. → Task 2 tests.
4. A brand-new user with no history: every value "—", charts show their empty line, no `NaN`. → Task 1 and Task 4 tests.
5. Cycle times past the axis (20 minutes, 15 days): dots stay inside the chart; the axis widens to the data. → Task 4 test.

---

### Task 1: The rules

**Files:**
- Create: `src/rules/engineering.ts`, `src/rules/engineering.test.ts`
- Modify: `src/domain/types.ts` (history types)

**Interfaces:**
- Produces, in `src/domain/types.ts`:
  ```ts
  export interface HistoryPull { url: string; repo: string; number: number; title: string; createdAt: string; mergedAt: string }
  export interface HistoryIssue { url: string; closedAt: string; closedReason: WorkItem['closedReason']; pullUrls: string[] }
  /** One request for your review, resolved: reviewedAt is your first counted review after it, null while unanswered. */
  export interface ReviewRequestRecord { url: string; repo: string; number: number; title: string; author: string; requestedAt: string; reviewedAt: string | null }
  export interface OpenPull {
    url: string; repo: string; number: number; title: string; createdAt: string; updatedAt: string
    additions: number; deletions: number; isDraft: boolean; checks: ChecksState
    reviewDecision: PullSignal['reviewDecision']; requestedReviewers: string[]
  }
  export interface MetricsHistory {
    since: string; fetchedAt: string
    merged: HistoryPull[]; closedIssues: HistoryIssue[]; requests: ReviewRequestRecord[]; openPulls: OpenPull[]
    /** Lists a page cap cut short. */
    truncated: { merged: boolean; issues: boolean; requests: boolean; open: boolean }
  }
  ```
- Produces, in `src/rules/engineering.ts`:
  ```ts
  export type ChangeKind = 'better' | 'worse' | 'same' | 'few' | 'none'
  export interface Change { kind: ChangeKind; pct: number | null }
  export interface WeekBar { label: string; start: string; pulls: number; issues: number; now: boolean }
  export interface CycleDot { week: number; ms: number; url: string }   // week 0 = oldest, 4 = this week
  export interface ReviewRow extends ReviewRequestRecord { turnaroundMs: number | null; slow: boolean }
  export interface OpenPullRow extends OpenPull { ageMs: number; forMs: number; waitingOn: string }
  export interface AgeBucket { label: '<1d' | '1–3d' | '3–7d' | '7–14d' | '14d+'; pulls: number; issues: number; stale: boolean }
  export interface EngineeringMetrics {
    weekStart: string; asOf: string                       // asOf: "Wed 10:00"
    throughput: { now: number; usual: number | null; change: Change; weeks: WeekBar[] }
    cycle: { median: number | null; usual: number | null; p90: number | null; change: Change; dots: CycleDot[]; medianAll: number | null; p90All: number | null }
    review: { median: number | null; usual: number | null; change: Change; reviews: number; pulls: number; rows: ReviewRow[] }
    wip: { open: number; stale: number; oldestMs: number | null; buckets: AgeBucket[] }
    openPulls: OpenPullRow[]
    truncated: string | null
  }
  export function engineeringMetrics(history: MetricsHistory | null, open: WorkItem[], now: Date, week: WeekRule): EngineeringMetrics
  export function formatDuration(ms: number): string
  export function compareWith(now: number | null, usual: number | null, better: 'higher' | 'lower', enough: boolean): Change
  export const median: (xs: number[]) => number | null
  export const p90: (xs: number[]) => number | null     // nearest rank
  ```
- Consumes: `recapStart` (`src/rules/recap.ts`), `addDays`, `localDate` (`src/rules/time.ts`), the board's open items (`RecapData.items`).

Rules the tests pin (from the spec's Definitions):
- Weeks: this week starts at `recapStart(now, week.start)` local midnight; the 4 previous whole weeks before it. Labels `W<ISO week number>`, this week `now`.
- Finished in a range: issues with `closedReason === 'completed'` closed in range, plus merged PRs in range whose URL is not in those issues' `pullUrls`.
- Usual throughput: median over the 4 previous weeks of the count from that week's start to the same offset as now.
- Cycle / review usual: median of the previous 4 weeks' items pooled; this week's value: median of this week's items. p90All / medianAll pool all 5 weeks.
- `compareWith`: `none` when now is null; `few` when `!enough` (fewer than 3 items this week, or fewer than 3 in the previous 4 weeks); pct = round((now − usual) / usual × 100); `same` within ±10; else `better`/`worse` by direction.
- Review rows: requests asked this week, answered this week, or unanswered; oldest asked first; `slow` when turnaround > p90 of the previous 4 weeks' turnarounds.
- Open PR rows: `waitingOn`: failing checks or changes requested or approved or draft → `you`; review requested with none yet → first requested login, `+n` for the rest; otherwise `you`. `forMs` = now − updatedAt; longest first.
- WIP: open items that are yours (issue assigned, PR you opened) from `open`; buckets by now − updatedAt; stale = 7 days or more (7–14d and 14d+).
- `truncated`: `"Showing your latest 100 merged pull requests."` (and the same pattern for "closed issues", "review requests"; joined with a space), null when nothing was cut.

- [ ] **Step 1: Write the failing tests** in `src/rules/engineering.test.ts` (invented repos `acme/app`, `acme/api`; people `sam-lee`, `ria-ng`; now = Wednesday 2026-12-16 10:00 local):
  ```ts
  it('formats durations as the two largest units', () => {
    expect([28*3600e3+0, 4*864e5+3600e3, 3*3600e3+600e3, 45*60e3, 2*864e5].map(formatDuration))
      .toEqual(['1d 4h', '4d 1h', '3h 10m', '45m', '2d'])
  })
  it('compares with usual: better, worse past 10%, same within it', () => {
    expect(compareWith(7, 5, 'higher', true)).toEqual({ kind: 'better', pct: 40 })
    expect(compareWith(28, 49, 'lower', true)).toEqual({ kind: 'better', pct: -43 })
    expect(compareWith(60, 49, 'lower', true)).toEqual({ kind: 'worse', pct: 22 })
    expect(compareWith(52, 49, 'lower', true)).toEqual({ kind: 'same', pct: 6 })
  })
  it('few items never judge; nothing at all is none', () => {
    expect(compareWith(1, 5, 'higher', false)).toEqual({ kind: 'few', pct: null })
    expect(compareWith(null, 5, 'higher', true)).toEqual({ kind: 'none', pct: null })
  })
  it('compares throughput with earlier weeks at the same point of the week', () => {
    // Each earlier week: 2 finished by Wednesday 10:00, 6 by Friday. This week: 3 by now.
    const m = engineeringMetrics(historyWith(/* fixture builder */), [], now, MONDAY)
    expect(m.throughput.usual).toBe(2)
    expect(m.throughput.change.kind).toBe('better')
    expect(m.throughput.weeks.map((w) => w.pulls + w.issues)).toEqual([6, 6, 6, 6, 3])
  })
  it('does not count a merged PR that closes a counted issue', () => { /* 1 issue + its PR → 1 */ })
  it('groups by local week: Sunday 23:30 local is the week before', () => { /* mergedAt '2026-12-13T16:30:00Z' → week 3, not 4 */ })
  it('cycle time: this week median, usual from the 4 weeks pooled, p90 over all five', () => { /* exact values */ })
  it('review rows: oldest asked first, unanswered kept, slow above the earlier p90', () => {})
  it('waiting on: you for failing, changes asked, approved, draft; the reviewers for a pending request', () => {
    // requestedReviewers ['sam-lee', 'ria-ng'] → 'sam-lee +1'
  })
  it('buckets open work by time since last activity; 7d and over is stale', () => {})
  it('says what was cut short', () => {
    expect(m.truncated).toBe('Showing your latest 100 merged pull requests.')
  })
  it('a new user with no history: every value null, change none, five empty weeks', () => {
    const m = engineeringMetrics(null, [], now, MONDAY)
    expect([m.throughput.usual, m.cycle.median, m.review.median]).toEqual([null, null, null])
    expect(m.cycle.change.kind).toBe('none')
    expect(m.throughput.weeks).toHaveLength(5)
  })
  ```
  Fill each `{}` with its fixture and exact expected values; every name above must exist.
- [ ] **Step 2:** `npx vitest run src/rules/engineering.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3:** Add the types to `src/domain/types.ts` and implement `src/rules/engineering.ts`.
- [ ] **Step 4:** `npx vitest run src/rules/engineering.test.ts && npx tsc --noEmit` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `git add src/domain/types.ts src/rules/engineering*.ts && git commit -m "feat: rules for an engineering view of the week"`

---

### Task 2: The history fetch

**Files:**
- Create: `src/data/history.ts`, `src/data/history.test.ts`, `src/data/__fixtures__/history-*.json` (invented)
- Modify: `src/data/queries.ts` (four query strings)

**Interfaces:**
- Consumes: `gql` (`src/data/graphql.ts`), `MetricsHistory` and its parts (Task 1), the `LAST_COMMIT` checks fragment and the issues' `closedByPullRequestsReferences` already in `queries.ts`.
- Produces:
  ```ts
  export const HISTORY_PAGE = 50, HISTORY_PAGES = 2
  export function resolveRequests(pr: unknown, viewer: string): ReviewRequestRecord[]
  export async function fetchHistory(token: string, viewer: string, since: string, now: Date, fetchImpl?: typeof fetch): Promise<MetricsHistory>
  ```
- Searches (each paginated, at most `HISTORY_PAGES` pages of `HISTORY_PAGE`; `truncated` true when a list still had a next page):
  - merged: `is:pr author:@me is:merged merged:>=<since>` → `createdAt mergedAt repository{nameWithOwner} number title url`
  - issues: `is:issue assignee:@me is:closed closed:>=<since>` → `closedAt stateReason url closedByPullRequestsReferences{nodes{url}}`
  - requests: `is:pr reviewed-by:@me -author:@me updated:>=<since>` and `is:pr user-review-requested:@me -author:@me`, merged by URL → `author{login} title number url repository{nameWithOwner}` and `timelineItems(last: 100, itemTypes: [REVIEW_REQUESTED_EVENT, REVIEW_REQUEST_REMOVED_EVENT, PULL_REQUEST_REVIEW, CLOSED_EVENT, MERGED_EVENT])` with `createdAt`, `requestedReviewer { ... on User { login } }`, and for reviews `author{login} submittedAt state body comments(first: 20){nodes{replyTo{id}}}`
  - open: `is:pr author:@me is:open` → `createdAt updatedAt additions deletions isDraft reviewDecision`, the checks fragment, `reviewRequests(first: 10){nodes{requestedReviewer{... on User{login} ... on Team{name}}}}`

`resolveRequests` walks the timeline in time order (algorithm, since the tests alone leave it open):
```
open = null
for event in timeline sorted by createdAt/submittedAt:
  REVIEW_REQUESTED for viewer   → if open is null: open = event time
  REVIEW_REQUEST_REMOVED viewer → open = null                     (dropped)
  CLOSED or MERGED              → open = null                     (dropped: no later review counts)
  viewer's review, counted      → if open: emit {requestedAt: open, reviewedAt: review time}; open = null
end: if open: emit {requestedAt: open, reviewedAt: null}
counted = state APPROVED or CHANGES_REQUESTED, or COMMENTED with a non-empty body or any comment whose replyTo is null
```

- [ ] **Step 1: Write the failing tests** in `src/data/history.test.ts`:
  ```ts
  it('measures a request to the first counted review', () => { /* requested 10:00, approved 13:10 → one record */ })
  it('starts a new measurement on a re-request', () => { /* request, review, request, review → two records */ })
  it('does not let a "+1" thread reply end a measurement', () => {
    // COMMENTED, empty body, one comment with replyTo → not counted; a later APPROVED ends it
  })
  it('drops a request removed before you reviewed, and one open when the PR closed', () => {})
  it('keeps an unanswered request with reviewedAt null', () => {})
  it('ignores requests to a team, and to other people', () => {})
  it('fetches each list, stops at two pages, and says which were cut', async () => {
    // fake fetch: merged list answers hasNextPage true on page 2 → truncated.merged true, 100 merged, 3 calls for merged at most
  })
  it('merges the two request searches by URL', async () => {})
  ```
- [ ] **Step 2:** `npx vitest run src/data/history.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3:** Add the query strings to `src/data/queries.ts`; implement `src/data/history.ts`.
- [ ] **Step 4:** `npx vitest run src/data/history.test.ts src/privacy.test.ts && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/data && git commit -m "feat: fetch five weeks of history for Metrics"`

---

### Task 3: The history hook

**Files:**
- Create: `src/state/useMetricsHistory.ts`, `src/state/useMetricsHistory.test.tsx`
- Modify: `src/state/useMyWork.ts` (sign-out clears the cache)

**Interfaces:**
- Consumes: `fetchHistory` (Task 2), `invoke('token_get')`, `recapStart`, `addDays`.
- Produces:
  ```ts
  export const HISTORY_CACHE_MS = 30 * 60_000
  export interface MetricsHistoryState { data: MetricsHistory | null; loading: boolean; failed: boolean; load(): void }
  export function useMetricsHistory(viewer: string | null, week: WeekRule): MetricsHistoryState
  export function clearMetricsHistory(): void
  ```
- `since` = the first day of the week 4 weeks before this week's first day. The cache is module-level, keyed by viewer; `load()` fetches only when the cache is missing or older than 30 minutes, and never twice at once. A failure keeps any cached data and sets `failed`.

- [ ] **Step 1: Write the failing tests:** "fetches once on load and serves the cache for 30 minutes", "fetches again after 30 minutes", "never runs two fetches at once", "a failure keeps the earlier data and says failed", "sign-out clears it" (calls `clearMetricsHistory`, then `load` fetches), "with no viewer, does nothing".
- [ ] **Step 2:** `npx vitest run src/state/useMetricsHistory.test.tsx` — Expected: FAIL.
- [ ] **Step 3:** Implement; call `clearMetricsHistory()` in `useMyWork`'s `signOut`.
- [ ] **Step 4:** `npx vitest run src/state && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: keep Metrics history for thirty minutes, in memory only"`

---

### Task 4: The page

**Files:**
- Create: `src/ui/EngineeringCharts.tsx` (`CycleChart`, `AgeChart`, `WeeksChart`), `src/ui/EngineeringCharts.test.tsx`
- Rewrite: `src/ui/MetricsView.tsx`, `src/ui/MetricsView.test.tsx`
- Delete: `src/ui/MetricsChart.tsx`, `src/ui/MetricsChart.test.tsx`, `src/rules/metrics.ts`, `src/rules/metrics.test.ts` (no other users)
- Modify: `src/ui/theme.css` (replace the `.mt-tile`/`.mc` rules no longer used; add the strip, panel, table and chart rules from the mockup's tokens), `src/ui/App.tsx` (pass `history`)

**Interfaces:**
- Consumes: `engineeringMetrics`, `formatDuration`, `EngineeringMetrics` (Task 1); `useMetricsHistory` (Task 3); `Week` (`useMyWork`).
- Produces: `MetricsView({ week, history, now, notice, onClose }: { week: Week; history: MetricsHistoryState; now: Date; notice: ReadyNotice | null; onClose(): void })`, loading `history.load()` and `week.load()` on open.
- Panels in order, each `<section className="mt-panel">` with an `h3` (the strip is one panel with four `.mt-cell`): strip (span 4), "Cycle time per merged PR" (span 2), "Open work by age" (span 2), "Your open pull requests" (span 4), "Finished per week" (span 2), "Review requests to you" (span 2). Copy, axis labels and legends as in the mockup and spec, except: header sub-line `Mon 14 – Wed 16 Dec · compared with your previous 4 weeks`; no Week/Sprint switch; this week's bar in Finished per week labelled `so far`; no usual line there; footer `From GitHub, fetched 09:42.` then the definitions line, then any `truncated` sentence. Charts are SVG with a visually hidden table of their values for screen readers, as the current charts do.

- [ ] **Step 1: Write the failing tests** in `MetricsView.test.tsx` (replace the old ones) and `EngineeringCharts.test.tsx`:
  ```ts
  it('loads the week and the history when it opens', () => {})
  it('shows bones, never zeros, while history is on its way', () => {})
  it('shows the strip: four measures, each with its definition, change and usual, and no mini bars', () => {
    // 'Throughput' '7' '+40%' 'usual 5 by Wed 10:00'; 'PR cycle time' '1d 4h' '−43%'; 'Review time' '3h 10m'; 'Work in progress' '4' '1 stale'
  })
  it('colours better green, worse amber, too few grey with "too few to compare"', () => {})
  it('shows every figure once: the weekly totals only in Finished per week', () => {})
  it('lists open pull requests newest first, with size, checks, review and waiting on', () => {})
  it('lists review requests oldest first; unanswered says waiting; slow ones amber', () => {})
  it('says in the footer what was cut short, after the definitions', () => {})
  it('a new user: dashes, empty charts, no NaN anywhere', () => {
    expect(document.body.textContent).not.toMatch(/NaN|undefined/)
  })
  it('offers Try again when history failed, the board untouched', () => {})
  it('goes back with Esc or the back button; has no tooltips', () => {})
  // EngineeringCharts
  it('keeps every dot inside the cycle chart, widening the axis to the data', () => { /* 20m and 15d dots */ })
  it('marks 7–14d and 14d+ stale in the age chart', () => {})
  ```
- [ ] **Step 2:** `npx vitest run src/ui/MetricsView.test.tsx src/ui/EngineeringCharts.test.tsx` — Expected: FAIL.
- [ ] **Step 3:** Build the charts and the page; delete the old files; wire `history` in `App.tsx` (`useMetricsHistory(viewer, weekRule)`).
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` — Expected: every test passes.
- [ ] **Step 5: Commit** `git commit -m "feat: Metrics as an engineering view of the week"`

---

### Task 5: Preview, layout suite, release note

**Files:**
- Modify: `src/preview/main.tsx` and `src/preview/fixtures.ts` (an invented `previewHistory` matching the mockup; `?history=loading|failed|empty|cut`), `scripts/layout/run.ts` (the Metrics checks), add `.changeset/metrics-engineering.md` (minor)

**Interfaces:**
- Consumes: `MetricsView` props (Task 4).
- Layout checks, at every size the suite already uses for Metrics: 6 `.mt-panel` blocks (not the old 10); none leaves the page sideways; the strip's four cells share one top and one height; no text runs past its panel (long title `#5218 Split the release workflow into one job per package, with a cache for each`, repo `acme/build-pipeline-shared-templates`); spans snap to the four columns at full width.

- [ ] **Step 1:** Update the layout checks first; run `npm run test:layout` — Expected: the Metrics checks FAIL (old page).
- [ ] **Step 2:** Add the preview history and states.
- [ ] **Step 3:** `npm run test:layout` — Expected: every check holds. Then `npx vitest run && npx tsc --noEmit && npx tsc --noEmit -p scripts/layout`.
- [ ] **Step 4:** Add the changeset: `Metrics shows how your week moved: throughput, PR cycle time and review time against your usual, open work by age, and what each open pull request is waiting on.`
- [ ] **Step 5: Commit** `git commit -m "feat: preview and layout checks for the engineering Metrics"`

After Task 5: a dry run in the real app (owner's rule) before any push.

### Task 6: Second round, from the owner's real account

Approved mockup: `docs/superpowers/specs/assets/2026-12-21-metrics-engineering-mockup-v2.png` (and its .html). It replaces the first mockup. Where the design doc says otherwise, this task wins; update the doc.

**Why:** on a real account with one very busy week the page read only the latest 100, all from one week, so three weeks looked empty and "usual" was wrong. On a Monday the strip was dashes. The dots' borders ran together, the open list was endless, and the pull request and issue colours were indistinguishable.

**Files:** `src/data/history.ts`, `src/data/queries.ts`, `src/rules/engineering.ts`, `src/ui/MetricsView.tsx`, `src/ui/EngineeringCharts.tsx`, `src/ui/theme.css`, `src/preview/fixtures.ts`, `src/preview/main.tsx`, `scripts/layout/run.ts`, their tests, the changeset, the design doc.

- [ ] **1. Read every week in full.** Merged pull requests are read with one search per week, the five in parallel, each covering exactly that local week as UTC instants (`merged:2026-11-22T17:00:00Z..2026-11-29T16:59:59Z`), 100 a page, up to 10 pages (GitHub's 1,000 results a search), merged and deduplicated by URL. Closed issues: one search, 100 a page, up to 10 pages. Review requests: 25 a page as now, up to 4 pages a search. Open pull requests: as now. `truncated.*` is true only when a search had more after its last allowed page, or found more (`issueCount`) than GitHub gave. Once one search fails, none asks for a further page. The footer's merged and issue notes no longer name 100: `Showing part of your merged pull requests.` / `Showing part of your closed issues.`; the review note stays. Test: 143 in one week and 72 three weeks earlier are all returned; the week queries' exact strings; a pull request on a boundary appears once; the caps.
- [ ] **2. The strip is never empty.** Under each of the first three figures, five small weekly bars with the value above and the week below (`W48` … `now`), the headline's week in the chart blue, the others muted; a week without a value shows `–` and a thin stub. Engineering metrics gain per-week medians for cycle and review time. When this week has no value (throughput 0, or no merged or reviewed pull request), the headline is last week's, followed by `last week`, with no change badge, and the context line reads `0 so far this week` / `median · none merged yet this week` / `median · none reviewed yet this week`. When last week has none either: the current `—` and its line. Once this week has a value: as today (badge, usual, p90), with `now` highlighted. Work in progress: one split bar, active muted and stale amber, `25 active` below; no bar when nothing is open. Each strip chart has a hidden table or label for screen readers.
- [ ] **3. Cycle time as a grid, with a switch to a map.**
  Approved mockups (view both, chart code in the .html files beside them, in docs/superpowers/specs/assets/):
  `2026-12-21-metrics-engineering-cycle-grid.png` and `2026-12-21-metrics-engineering-cycle-map.png`.

  - The dot chart and its median/p90 lines go away, with the rules only it used (dots stay in the metrics as the source for both views; drop medianAll/p90All if nothing else reads them).
  - **Switch:** `Grid | Map` in the "Cycle time per merged PR" header, reusing the app's segmented control style, small. Default Grid. The choice is remembered the way the app remembers its other view choices (settings), with an old stored settings file still loading. Real radio/toggle semantics, keyboard reachable, whole focus ring. No switch when there is nothing merged in five weeks (the existing empty line shows).
  - **Grid (default):** rows are the five weeks (`W48` … `now`), columns `<15m`, `15m–1h`, `1–4h`, `4–12h`, `12h–1d`, `1–3d`, `3–7d`, `7d+` (lower bound included, upper excluded). Each cell shows its count and is shaded by its share of that week's merged pull requests; an empty cell is a pale tile without a number. Caption `PRs merged, shaded by share of the week`, legend `few … most`. The number must have at least 4.5:1 contrast on its shade in both themes (compute it; use fixed shade steps with a fixed ink each). The buckets are a pure function in src/rules/engineering.ts with tests, bounds included.
  - **Map:** filled contour bands with thin contour lines of how merges are spread over log time, as in the mockup, blended softly between neighbouring weeks. Each week's weight is its share curve times sqrt(its count / the busiest week's count), and its peak is at most that same root times the busiest week's peak (a week already lower keeps its weight), so a few merges close together in a quiet week never outshine a busy week spread out. Every merge still reaches the faintest band, one alone in its week or far from the rest. A short vertical line marks each week's median. The axis spans the data with room, so shapes are not cut at an edge except below 1m. Caption `where your merges cluster`, `week's median`, legend `few … most`. A week without merges says `none merged yet` when it is this week. SVG paths (marching squares) or canvas, your choice; crisp on retina, right after a resize, theme tokens for colour, repainted on a theme change, and cheap (a coarse field is fine). The field computation is a pure tested function (weights, a quiet week's peak below a busy week's, one pull request, none, all the same value).
  - Both views fill the same box, so switching moves nothing else. The screen-reader table (week by bucket counts) is there in both.
  - Preview: `?cycle=map`. Layout checks: both views at every size and theme already used, default and busy histories: inside the panel, same panel height, labels not touching.
- [ ] **4. Colours.** Chart tokens `--ch-pr` (light #4255CB, dark #4C86F0) and `--ch-iss` (light #0E9384, dark #17A68F), used by Open work by age and Finished per week. In Open work by age the stale buckets keep the two kinds' colours on a pale amber area marked `stale`; totals above each bar. `AgeBucket` already has both counts.
- [ ] **5. Tables.** Both tables: one line a row; long titles, repositories and names cut with an ellipsis, never wrapped, all columns visible at 820px. Your open pull requests shows exactly 3 rows and scrolls inside its panel for the rest, header fixed, newest first; both tables sort by any column (see the design). Review requests to you shows 4 rows and scrolls the same way. A scroll area only when there is more; it can be reached and scrolled with the keyboard, with its focus ring whole. A count pill beside each title: the full total, `100+` when the open list was cut short. No pill when the list is empty.
- [ ] **6. Preview and layout.** Preview history gains `?history=busy` (one very busy week, two quiet ones, 0 this week; long lists; every number and name invented). Layout checks at the suite's sizes, both themes, for the default and busy histories: panels as before; 3 and 4 rows visible, whole; no wrapped row; strip labels do not touch each other; no text past its panel.

Run: `npx vitest run`, both `tsc`, `npm run test:layout`.
