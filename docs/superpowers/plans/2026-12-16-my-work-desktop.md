# Dayline Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dayline, a personal macOS app that shows everything that's yours across GitHub Projects. The main window has a board and a table; a menu-bar panel called "Your day" gives a quick look. It's read-only and fed by the GitHub GraphQL API.

**Architecture:** Tauri 2 shell (Rust) for the Keychain, tray, panel window, notifications and global shortcut. React and TypeScript UI. Three layers:
- `src/data/` fetches from GitHub and normalises into domain types.
- `src/rules/` holds pure functions that decide every state on screen; they're tested first.
- `src/ui/` renders a `Board` produced by the rules.

Nothing in `src/rules/` imports React, Tauri or `fetch`.

**Tech Stack:**
- Tauri 2 with plugins: store, notification, global-shortcut, positioner, opener.
- Rust crates: `keyring` and `window-vibrancy`.
- React 19, TypeScript (strict) and Vite.
- Vitest and Testing Library.
- `@primer/octicons` for icons, and Instrument Sans (bundled, via `@fontsource/instrument-sans`).

**Spec:** `docs/superpowers/specs/2026-12-16-my-work-desktop-design.md`. Read it with this plan. Its "Proposed" section is binding.

## Global Constraints

- **Read-only:** no GraphQL mutation anywhere in the codebase. Clicking an item opens its GitHub URL in the browser.
- **Data goes only to GitHub:** `api.github.com/graphql` is the only network host. No analytics, no crash reporting, no remote fonts. Fonts are bundled.
- **Token:** stored only in the macOS Keychain (service `dayline`, account `github`). It's never written to settings, the cache, logs or the console.
- **Icons:** Octicons inline SVG only. No emoji or Unicode symbols used as icons (✓ ✕ ▾ ● ◆ and so on) in any UI string. The one exception is macOS key glyphs in shortcut hints (⌘ ⇧), which are text, not icons.
- **Themes:** Daylight and Night shift, following the macOS appearance, with a manual override in settings. Token values come from the mockup sources in `.superpowers/brainstorm/*/content/final-board.html` (`.mk` is light, `.mk.dark` is dark).
- **Typeface:** Instrument Sans, weights 400, 500 and 600.
- **Lanes:** Next, In progress, Done. In the panel they're labelled Next, Doing, Done.
- **Rows:** Bugs, Features and tasks, Your reviews.
- **"Mine" defaults:** assigned on, reviews on, created off, mentions off.
- **Done window without sprints:** 7 days (adjustable). Due soon means within 3 days.
- **Refresh:** every 5 minutes, on window focus, and manually.
- **Main window shortcut:** ⌘⇧M (`CmdOrCtrl+Shift+M`).
- **macOS only** for version one.
- **Git:** never commit real company data in fixtures. Hand-write fixtures with invented content. `screenshots/` holds real company issue titles: don't push the repo anywhere public. No AI attribution in commit messages.
- **Branches:** work on the `feat/my-work-v1` branch, never on `main`.

## Review Focus

1. **A token without `read:project`.** The GraphQL call returns `INSUFFICIENT_SCOPES` and `projectItems` comes back empty. The user must see "Your token can't read projects. Add the read:project scope.", not a board that silently has no project fields. Test in Task 6.
2. **A status option added or renamed after the user saved a mapping.** An unknown option falls back to `guessLane`; it never crashes or drops the item. Test in Task 2.
3. **Date-only target dates against local time.** With today at 2026-12-16 00:30 in +07:00 and a target date of `2026-12-16`, the item is "Due today" (due soon, 0 days), not overdue and not shifted by UTC. Test in Task 4.
4. **First launch offline, or the API down, with no cache.** Show an error with a Retry button, never an empty board that reads as "no work". With a cache, show it with "Offline, showing data from HH:MM". Test in Task 7.
5. **A project item with no status value set.** It goes to Next, not "excluded", and not Done. Test in Task 2.

---

## File Structure

```
gh-projects-frontend/
  package.json, vite.config.ts, tsconfig.json, index.html, panel.html
  src-tauri/
    Cargo.toml, tauri.conf.json, capabilities/default.json
    icons/tray.png, icons/tray-attention.png         # 22pt template PNGs (Octicon issue-tracks; attention adds a dot)
    src/main.rs, src/lib.rs                           # app setup, plugin registration
    src/token.rs                                      # Keychain + gh CLI token commands
    src/tray.rs                                       # tray icon, panel toggle, attention state
  src/
    domain/types.ts                                   # every shared type
    rules/statusMap.ts      rules/statusMap.test.ts
    rules/bugs.ts           rules/bugs.test.ts
    rules/time.ts           rules/time.test.ts
    rules/parents.ts        rules/parents.test.ts
    rules/signal.ts         rules/signal.test.ts
    rules/board.ts          rules/board.test.ts
    data/graphql.ts                                   # fetch wrapper, error typing
    data/queries.ts                                   # query strings
    data/normalize.ts       data/normalize.test.ts    # raw GraphQL -> domain
    data/fetchMine.ts                                 # orchestrates searches + project metadata
    data/__fixtures__/*.json                          # hand-written, invented content
    state/settings.ts       state/settings.test.ts
    state/useMyWork.ts      state/viewState.ts  state/viewState.test.ts
    notify/diff.ts          notify/diff.test.ts
    ui/theme.css  ui/Icon.tsx  ui/App.tsx  ui/Header.tsx
    ui/board/BoardView.tsx  ui/board/Card.tsx  ui/board/ParentCard.tsx  ui/board/*.test.tsx
    ui/table/TableView.tsx  ui/table/TableView.test.tsx
    ui/panel/YourDay.tsx    ui/panel/YourDay.test.tsx  ui/panel/main.tsx
    ui/settings/SettingsView.tsx  ui/signin/SignIn.tsx
```

---

### Task 1: Repository, scaffold and domain types

**Files:**
- Create: the whole scaffold above (empty modules may be added by later tasks), `.gitignore`, `src/domain/types.ts`
- Test: `src/domain/types.test.ts` (type-level smoke test)

**Interfaces:**
- Produces (in `src/domain/types.ts`, used by every later task):

```ts
export type Lane = 'next' | 'progress' | 'done'
export type RowKind = 'bugs' | 'work' | 'reviews'
export type MineReason = 'assigned' | 'review' | 'created' | 'mentioned'
export interface MineSettings { assigned: boolean; reviews: boolean; created: boolean; mentions: boolean }

export interface StatusField { id: string; name: string; options: string[] }
export interface ProjectMeta {
  id: string; number: number; title: string; owner: string; url: string
  colorIndex: number                              // 0..5, stable per project id
  statusFields: StatusField[]                     // "Status", "Bug Status", ...
  iteration: { fieldName: string; iterations: Iteration[] } | null
  size: { fieldName: string; kind: 'points' | 'tshirt' } | null
  estimateFieldName: string | null
  targetDateFieldName: string | null
  priority: { fieldName: string; options: string[] } | null   // option order = priority order
}
export interface Iteration { id: string; title: string; startDate: string; durationDays: number }
export interface ProjectValues {
  projectId: string; updatedAt: string
  status: { fieldName: string; option: string } | null
  iterationId: string | null
  size: string | number | null; estimate: number | null
  targetDate: string | null                        // 'YYYY-MM-DD'
  priority: string | null
}
export type ChecksState = 'pass' | 'fail' | 'pending' | 'none'
export interface PullSignal {
  number: number; url: string; state: 'open' | 'closed' | 'merged'; isDraft: boolean
  checks: ChecksState
  reviewDecision: 'approved' | 'changes_requested' | 'review_required' | null
}
export interface WorkItem {
  id: string; kind: 'issue' | 'pr'; number: number; repo: string; title: string; url: string
  state: 'open' | 'closed' | 'merged'
  closedReason: 'completed' | 'not_planned' | 'duplicate' | null
  closedAt: string | null; updatedAt: string
  issueType: string | null; labels: string[]
  reasons: MineReason[]
  projectValues: ProjectValues[]
  parentId: string | null
  subIssues: WorkItem[]                            // one level, shallow (their own subIssues empty)
  pulls: PullSignal[]                              // linked closing PRs, or self for kind 'pr'
}
export interface ReviewItem {
  pr: WorkItem
  reviewState: 'requested' | 'rereview' | 'submitted'
  requestedBy: string | null; submittedAt: string | null
}
export interface StatusMappings { [projectId: string]: { [fieldName: string]: { [option: string]: Lane } } }

export type TimeMode =
  | { kind: 'sprint'; title: string; start: string; end: string; daysLeft: number }
  | { kind: 'week'; weekdays: string[]; todayIndex: number; doneSince: string }

export type SignalTone = 'bad' | 'warn' | 'muted' | 'merged' | 'ok' | 'review'
export interface Signal {
  kind: 'checks_failing' | 'overdue' | 'due_soon' | 'awaiting_approval' | 'subissues' | 'size' | 'merged' | 'approved' | 'from'
  text: string; tone: SignalTone
}
export interface ParentSummary {
  done: number; progress: number; next: number; total: number; bugCount: number
  children: { item: WorkItem; lane: Lane; mine: boolean; checksFailing: boolean }[]
}
export interface Card {
  key: string; item: WorkItem; row: RowKind; lane: Lane; isBug: boolean
  project: { id: string; title: string; colorIndex: number } | null   // null = "No project"
  alsoIn: number; signal: Signal | null; parent: ParentSummary | null
}
export interface Board {
  mode: TimeMode
  cells: Record<RowKind, Record<Lane, Card[]>>
  needsYou: number                                // failing checks + new review requests + overdue (drives tray dot)
  generatedAt: string
}
```

- [ ] **Step 1: Initialise the repo.** In the repo root, run `git init -b main`. Add `.gitignore` with `node_modules/`, `dist/`, `src-tauri/target/`, `.superpowers/`. Commit only `docs/` on `main` ("docs: design and plan for My Work"). Then run `git switch -c feat/my-work-v1`.
- [ ] **Step 2: Scaffold.** Run `npm create tauri-app@latest . -- --template react-ts --manager npm --yes`. Keep the generated files and add `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`, `@primer/octicons`, `@fontsource/instrument-sans`. Set `"strict": true`. Add the scripts `"test": "vitest run"` and `"typecheck": "tsc --noEmit"`.
- [ ] **Step 3: Write `src/domain/types.ts`** exactly as above. Write `src/domain/types.test.ts` with one test that builds a minimal `WorkItem` literal and asserts `item.subIssues.length === 0`. This proves the types compile under Vitest.
- [ ] **Step 4: Verify.** `npm run typecheck && npm test` passes. `npm run tauri dev` opens the template window.
- [ ] **Step 5: Commit** with "chore: scaffold Tauri app and domain types".

---

### Task 2: Status mapping and lanes

**Files:**
- Create: `src/rules/statusMap.ts`, `src/rules/bugs.ts`
- Test: `src/rules/statusMap.test.ts`, `src/rules/bugs.test.ts`

**Interfaces:**
- Consumes: `Lane`, `WorkItem`, `ProjectValues`, `StatusMappings` from Task 1.
- Produces:
  - `guessLane(option: string): Lane`
  - `laneFor(item: WorkItem, values: ProjectValues | null, mappings: StatusMappings): Lane | 'excluded'`
  - `isBug(item: WorkItem): boolean`

- [ ] **Step 1: Write the failing tests.**
  - `guessLane`, case-insensitive:
    - `'Done'`, `'Closed'` and `'Shipped'` give `'done'`.
    - `'In progress'`, `'In review'` and `'Doing'` give `'progress'`.
    - `'Backlog'`, `'Ready'`, `'Todo'` and `''` give `'next'`.
  - `laneFor`:
    - A closed item with `closedReason: 'completed'` and status `'Ready'` gives `'done'`.
    - A closed item with `'not_planned'` gives `'excluded'`, and so does `'duplicate'`.
    - An open item whose saved mapping has `{p1: {Status: {Ready: 'progress'}}}` and status `Ready` gives `'progress'`.
    - An open item with status `'Blocked'`, which isn't in the saved mapping, gives `'next'` (Review Focus 2).
    - An open item with `values.status === null` gives `'next'` (Review Focus 5).
    - An open item with `values === null`: with one linked PR `state: 'open'` it gives `'progress'`; with no PRs it gives `'next'`.
    - A `kind: 'pr'` item that is `merged` gives `'done'`. A `kind: 'pr'` item that is open or a draft gives `'progress'`.
    - An open issue whose linked PR is `merged` keeps its status lane (status `'Ready'` gives `'next'`).
  - `isBug`:
    - `issueType: 'Bug'` gives true.
    - `issueType: null` with labels `['bug']` gives true, and with `['Bug']` also gives true.
    - `issueType: 'Task'` with labels `['bug']` gives false (the type wins).
- [ ] **Step 2: Run** `npx vitest run src/rules/statusMap.test.ts src/rules/bugs.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement.** `guessLane` matches the substrings `done|closed|shipped|complete`, then `progress|review|doing|wip`, else `next`. `laneFor` applies these in order:
  1. A closed reason of not planned or duplicate gives excluded.
  2. Closed or merged gives done.
  3. A PR gives progress.
  4. A saved mapping wins.
  5. Otherwise `guessLane`.
  6. With no status, use the PR rule.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** with "feat: lanes from project status and bug detection".

---

### Task 3: Time mode, due dates and the done window

**Files:**
- Create: `src/rules/time.ts`
- Test: `src/rules/time.test.ts`

**Interfaces:**
- Consumes: `TimeMode`, `ProjectMeta`, `ProjectValues`.
- Produces:
  - `timeMode(projects: ProjectMeta[], filterProjectId: string | null, today: Date, doneWindowDays: number): TimeMode`
  - `inDoneWindow(closedAt: string, mode: TimeMode, today: Date): boolean`
  - `dueSignal(targetDate: string | null, today: Date): { kind: 'overdue'; days: number } | { kind: 'due_soon'; days: number } | null`
  - `localDate(d: Date): string` (YYYY-MM-DD in the local zone)

- [ ] **Step 1: Write the failing tests.**
  - `timeMode`, with a project that has an iteration field and an iteration `{title:'Sprint 24', startDate:'2026-12-09', durationDays:14}`:
    - When that project is the filter and today is 2026-12-16, it returns `{kind:'sprint', title:'Sprint 24', end:'2026-12-22', daysLeft:6}`.
    - With the same project and `filterProjectId: null` but a second project without iterations, it returns `kind:'week'`.
    - In week mode on Wednesday 2026-12-16, `weekdays` is `['Mon','Tue','Wed','Thu','Fri']`, `todayIndex` is 2, and `doneSince` is `'2026-12-09'` with `doneWindowDays` 7.
  - `inDoneWindow`: in week mode, `'2026-12-10T08:00:00Z'` is true and `'2026-12-01T08:00:00Z'` is false. In sprint mode, a date before the sprint start is false.
  - `dueSignal`:
    - With today 2026-12-16, `'2026-12-15'` gives `{overdue, days:1}`, `'2026-12-19'` gives `{due_soon, days:3}`, `'2026-12-20'` gives `null`, and `null` gives `null`.
    - Review Focus 3: with `TZ=Asia/Bangkok` and today `new Date('2026-12-15T17:30:00Z')` (00:30 local on the 16th), `'2026-12-16'` gives `{due_soon, days:0}`. Set `process.env.TZ` in the test file header via `vi.stubEnv` before the dates are built.
- [ ] **Step 2: Run** `npx vitest run src/rules/time.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Compare calendar dates built from local `getFullYear`, `getMonth` and `getDate`; never use `toISOString().slice(0,10)` for today. A sprint is current when `start <= today < start + durationDays`. With no current iteration, use week mode.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with "feat: sprint or week mode and due dates".

---

### Task 4: Parent issues

**Files:**
- Create: `src/rules/parents.ts`
- Test: `src/rules/parents.test.ts`

**Interfaces:**
- Consumes: `laneFor` and `isBug` (Task 2), `ParentSummary`, `WorkItem`, `StatusMappings`.
- Produces:
  - `summarizeParent(parent: WorkItem, mineIds: Set<string>, mappings: StatusMappings): ParentSummary`
  - `placeParent(s: ParentSummary): Lane`

- [ ] **Step 1: Write the failing tests** with a parent of 14 sub-issues: 2 closed completed, 3 with status `In progress`, 9 with status `Backlog`, plus 1 closed `not_planned`.
  - `summarizeParent` gives `{done:2, progress:3, next:9, total:14}`; the not planned one is not counted.
  - `children` order: progress first, then next, then done. Mine come first within each group when `mineIds` holds some of them.
  - `placeParent` gives `'progress'`.
  - All done gives `'done'`. 0 done with 0 progress gives `'next'`. 2 done, 0 progress and 12 next gives `'progress'` (the exact spec rule).
  - A sub-issue with `projectValues: []` and an open linked PR counts as progress. One that's closed counts as done.
  - One bug sub-issue gives `bugCount: 1`. A child with a PR whose `checks: 'fail'` has `checksFailing: true`.
  - A parent with `subIssues: []` makes `summarizeParent` return `total: 0`. The board treats such a parent as a normal card (asserted in Task 6).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Each child's lane is `laneFor(child, child.projectValues[0] ?? null, mappings)`. Drop `'excluded'` children.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with "feat: parent progress and placement from sub-issues".

---

### Task 5: Card signal line and sizes

**Files:**
- Create: `src/rules/signal.ts`
- Test: `src/rules/signal.test.ts`

**Interfaces:**
- Consumes: `dueSignal` (Task 3), `ParentSummary`, `ProjectMeta`, `ProjectValues`, `Signal`.
- Produces:
  - `sizeLabel(values: ProjectValues | null, meta: ProjectMeta | null): string | null`
  - `pickSignal(args: { item: WorkItem; lane: Lane; values: ProjectValues | null; meta: ProjectMeta | null; parent: ParentSummary | null; today: Date }): Signal | null`

- [ ] **Step 1: Write the failing tests.** These are exact texts.
  - **Priority order:** a card that is both failing checks and overdue gives `{kind:'checks_failing', text:'Checks failing', tone:'bad'}`.
  - **Overdue:** 1 day gives `'Overdue 1 day'` and 3 days gives `'Overdue 3 days'`, tone `'bad'`.
  - **Due soon:**
    - 0 days gives `'Due today'` and 1 day gives `'Due tomorrow'`, tone `'warn'`.
    - 2 or 3 days gives `'Due '` plus the weekday name. With today 2026-12-16, `'2026-12-19'` gives `'Due Friday'`.
  - **Waiting on approval:** a PR with `reviewDecision: 'review_required'` gives `'Waiting on approval'`, tone `'muted'`.
  - **Parent progress:** `'2 of 14 done'`, tone `'muted'`.
  - **Size:**
    - When `meta.size.kind === 'points'` and `size: 5`, the text is `'5 points'`; 1 point gives `'1 point'`.
    - A T-shirt size gives `'Size M'`.
    - With no size but `estimate: 3`, the text is `'Estimate 3'`.
  - **Done lane:** a merged PR gives `{kind:'merged', text:'Merged', tone:'merged'}`. An open issue whose PR is merged also gives `'Merged'` (the forgotten close stays visible).
  - **Nothing applies:** the result is `null`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the order from the spec:
  1. Failing checks
  2. Overdue
  3. Due soon
  4. Waiting on approval
  5. Sub-issue progress
  6. Size

  In the Done lane only `Merged`, `Approved` or `null` apply.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** with "feat: one-line card signal".

---

### Task 6: Board assembly and the GitHub data layer

The rules come together in one assembler, fed by the data layer. They ship together because the assembler's input shape is the data layer's output.

**Files:**
- Create: `src/rules/board.ts`, `src/data/graphql.ts`, `src/data/queries.ts`, `src/data/normalize.ts`, `src/data/fetchMine.ts`, `src/data/__fixtures__/search-issues.json`, `src/data/__fixtures__/search-reviews.json`, `src/data/__fixtures__/project-meta.json`, `src/data/__fixtures__/scope-error.json`
- Test: `src/rules/board.test.ts`, `src/data/normalize.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 1 to 5.
- Produces:
  - `buildBoard(input: { items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]; mappings: StatusMappings; filterProjectId: string | null; doneWindowDays: number; today: Date }): Board`
  - `class TokenScopeError extends Error { missing: string[] }` and `class GithubError extends Error { status: number }`
  - `gql<T>(token: string, query: string, variables: object, fetchImpl?: typeof fetch): Promise<T>`
  - `normalizeIssues(raw: unknown, reason: MineReason): WorkItem[]`, `normalizeReviews(raw: unknown, viewer: string): ReviewItem[]`, `normalizeProject(raw: unknown): ProjectMeta`
  - `fetchMine(token: string, mine: MineSettings, fetchImpl?: typeof fetch): Promise<{ viewer: string; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[] }>`
  - `buildSearchQueries(mine: MineSettings, doneSince: string): string[]`

- [ ] **Step 1: Write the failing board tests** (`board.test.ts`, hand-built items).
  - **Dedup:** the same issue arriving with reasons `assigned` and `mentioned` gives one card whose `item.reasons` holds both.
  - **Parents:**
    - A parent whose sub-issues are also in `items` gives one parent card in Features and tasks. Its non-bug sub-issues get no cards of their own.
    - A bug sub-issue gets its own card in `cells.bugs` and still counts in `parent.bugCount`.
    - A parent with `subIssues: []` gives a normal card.
  - **Projects:**
    - An issue in two projects with `filterProjectId: null` uses the `projectValues` entry with the latest `updatedAt`, and has `alsoIn: 1`.
    - With `filterProjectId` set to the other project, that project's values are used.
    - An issue in no project has `project: null`. With a filter set, items not in that project are left out.
  - **Done window:** a closed issue outside the done window is absent. An `excluded` one is absent.
  - **Reviews row:** `requested` goes to `reviews.next`, `rereview` to `reviews.progress`, and `submitted` inside the window to `reviews.done`. The signal is `{kind:'from', text:'From Sam Rivera', tone:'review'}`.
  - **PRs:** an open PR of mine with no linked issue in `items` gets a card in Features and tasks, `progress` lane. A PR that closes an issue already in `items` gets no card of its own.
  - **Order in Next:** sprint order first (iteration start date), then priority (option index), then target date (earliest first, nulls last). An overdue item keeps its sorted position.
  - **needsYou:** counts cards with signal `checks_failing` or `overdue`, plus `requested` reviews.
- [ ] **Step 2: Write the failing data tests** (`normalize.test.ts`) against the fixtures. The fixtures are hand-written, mimicking GitHub's response shape, with invented repos, titles and logins.
  - `normalizeIssues` maps:
    - `issueType.name`, `labels.nodes[].name` and `stateReason` (`NOT_PLANNED` becomes `'not_planned'`, `DUPLICATE` becomes `'duplicate'`)
    - `projectItems.nodes[].fieldValues`: single select becomes `status` or `priority`, iteration becomes `iterationId`, number becomes `size` or `estimate`, date becomes `targetDate`, picked by field name using the project meta
    - `subIssues.nodes`
    - `closedByPullRequestsReferences.nodes` with `statusCheckRollup.state` (`FAILURE` or `ERROR` become `'fail'`, `PENDING` or `EXPECTED` become `'pending'`, `SUCCESS` becomes `'pass'`, null becomes `'none'`) and `reviewDecision`
  - `normalizeProject` gives:
    - each single-select field named `Status` or ending in ` Status` as a `statusFields` entry
    - the first iteration field
    - `size`: a number field named `Points` or `Story points` is `points`; a single-select named `Size` is `tshirt`
    - `estimateFieldName` for a number field named `Estimate`
    - `targetDateFieldName` for the date field named `Target date` (else `End date`, else `Due date`)
    - `priority` options in order
    - `colorIndex`, the same across calls for the same id
  - Review Focus 1: `gql` given `scope-error.json` (an `errors[]` entry with `type: 'INSUFFICIENT_SCOPES'` and a message naming `read:project`) rejects with a `TokenScopeError` whose `missing` is `['read:project']`. HTTP 401 rejects with `GithubError` status 401.
- [ ] **Step 3: Run** `npx vitest run src/rules/board.test.ts src/data`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - `queries.ts`: a search query (`search(type: ISSUE, query: $q, first: 50, after: $cursor)`) returning the fields `normalizeIssues` reads, with `subIssues(first: 50)`. A project meta query by node id (`node(id:) { ... on ProjectV2 { fields(first: 50) ... } }`). A viewer query.
  - `buildSearchQueries`, one string per enabled option:
    - `is:open assignee:@me` and `is:closed assignee:@me closed:>=<doneSince>`
    - `author:@me is:pr`
    - `author:@me is:issue`
    - `mentions:@me is:open`
    - `is:pr is:open review-requested:@me` and `is:pr reviewed-by:@me updated:>=<doneSince>`
  - `fetchMine` pages each search until `hasNextPage` is false. It collects the distinct project ids, fetches each project's meta once per call, and memoises them in a `Map`.
  - A `rereview` review means `reviewed-by:@me` and the PR's last commit is newer than my latest review.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Smoke test against the real API** with no commit of its output. Run `GH_TOKEN=$(gh auth token) npx tsx scripts/smoke.ts`. The script calls `fetchMine` and `buildBoard` and prints only counts per cell. Expected: non-zero counts and no thrown error. Delete nothing; `scripts/smoke.ts` is committed, its output is not.
- [ ] **Step 7: Commit** with "feat: board assembly and GitHub data layer".

---

### Task 7: Settings, token, cache and refresh state

**Files:**
- Create: `src/state/settings.ts`, `src/state/viewState.ts`, `src/state/useMyWork.ts`, `src-tauri/src/token.rs`; modify `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml` (`keyring = { version = "3", features = ["apple-native"] }`) and `capabilities/default.json`
- Test: `src/state/settings.test.ts`, `src/state/viewState.test.ts`, a Rust unit test in `token.rs`

**Interfaces:**
- Consumes: `fetchMine`, `buildBoard`, `TokenScopeError` and `GithubError` (Task 6).
- Produces:
  - `interface Settings { mine: MineSettings; doneWindowDays: number; statusMappings: StatusMappings; notifications: { checksFailed: boolean; reviewRequested: boolean; overdue: boolean }; theme: 'system' | 'light' | 'dark'; view: 'board' | 'table'; tableHiddenColumns: string[]; filterProjectId: string | null }`
  - `DEFAULT_SETTINGS`, `loadSettings(): Promise<Settings>`, `saveSettings(s: Settings): Promise<void>` (via `@tauri-apps/plugin-store`, file `settings.json`)
  - `type ViewState = { kind: 'signed_out' } | { kind: 'loading' } | { kind: 'ready'; board: Board; offlineSince: string | null } | { kind: 'error'; message: string; canRetry: boolean }`
  - `deriveViewState(args: { hasToken: boolean; cache: { board: Board; fetchedAt: string } | null; lastError: Error | null; loading: boolean }): ViewState`
  - `useMyWork(): { state: ViewState; refresh(): void; lastUpdated: string | null; settings: Settings; setSettings(s: Settings): void }`
  - Tauri commands: `token_get() -> Option<String>`, `token_save(token: String)`, `token_delete()`, `token_from_gh_cli() -> Result<String, String>`

- [ ] **Step 1: Write the failing tests.**
  - `DEFAULT_SETTINGS.mine` equals `{assigned:true, reviews:true, created:false, mentions:false}`, `doneWindowDays` is 7, `tableHiddenColumns` is `['updated']`, and `theme` is `'system'`.
  - `loadSettings` merges a stored partial object over the defaults, so a missing key gets its default.
  - `deriveViewState`:
    - no token gives `signed_out`
    - token, no cache and loading gives `loading`
    - token, no cache and an error gives `error` with `canRetry: true` (Review Focus 4)
    - token, a cache and an error gives `ready` with `offlineSince` equal to the cache's `fetchedAt`
    - a `TokenScopeError` with no cache gives `error` with the message `"Your token can't read projects. Add the read:project scope."` and `canRetry: false`
  - Rust: `parse_gh_output("gho_abc\n")` returns `"gho_abc"`, and empty output returns `Err`.
- [ ] **Step 2: Run** `npx vitest run src/state` and `cargo test --manifest-path src-tauri/Cargo.toml`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `token.rs` uses `keyring::Entry::new("dayline", "github")`. `token_from_gh_cli` runs `gh auth token` via `std::process::Command`, trying `/opt/homebrew/bin/gh` then `/usr/local/bin/gh`, because the app's PATH is minimal.
  - `useMyWork`:
    - Keeps the last good `{board, fetchedAt}` in the store file `cache.json`. It holds board data only, never the token.
    - Refreshes on mount, every 300000 ms, on `window` focus, and on `refresh()`.
    - Rebuilds the board from cached raw data when only settings change.
- [ ] **Step 4: Run both.** Expected: PASS.
- [ ] **Step 5: Commit** with "feat: settings, Keychain token, cache and refresh state".

---

### Task 8: Theme, icons and the board view

**Files:**
- Create: `src/ui/theme.css`, `src/ui/Icon.tsx`, `src/ui/App.tsx`, `src/ui/Header.tsx`, `src/ui/board/BoardView.tsx`, `src/ui/board/Card.tsx`, `src/ui/board/ParentCard.tsx`, `src/ui/signin/SignIn.tsx`
- Test: `src/ui/board/Card.test.tsx`, `src/ui/board/ParentCard.test.tsx`, `src/ui/Icon.test.tsx`

**Interfaces:**
- Consumes: `useMyWork` (Task 7), `Board`, `Card`, `TimeMode`.
- Produces:
  - `<Icon name={OcticonName} size?: 12 | 14 | 16 />`
  - `<BoardView board={Board} onOpen={(url: string) => void} />`
  - `<Header mode={TimeMode} lastUpdated={string|null} offlineSince={string|null} ... />`
  - `openUrl(url)` via `@tauri-apps/plugin-opener`

- [ ] **Step 1: Write the failing component tests.**
  - `Icon` renders an `<svg>` with `aria-hidden="true"` and the Octicon's path for `bug`.
  - `Card` with signal `{kind:'overdue', text:'Overdue 1 day', tone:'bad'}` renders that exact text and an svg, and its text has no character in the ranges U+2190 to U+2BFF or U+1F300 to U+1FAFF.
  - A bug card has the class `bug`, and a done card has the class `done`. Clicking it calls `onOpen` with `item.url`.
  - `ParentCard` with the 14-child summary renders `'2 of 14 done'`.
    - It renders a progress bar whose three segments have `flex` values 2, 3 and 9.
    - It renders the first 5 children, in progress first, then a `'Show all 14'` button that reveals all of them.
    - Children not in `mineIds` have the class `not-mine`.
    - With `bugCount: 1`, it renders a bug icon with the text `'1 bug'`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Copy the CSS custom properties for `.mk` and `.mk.dark` from the mockup sources into `theme.css` as `:root` and `[data-theme=dark]`. `App` sets `data-theme` from settings, or from `matchMedia('(prefers-color-scheme: dark)')` when the theme is `system`.
  - Import `@fontsource/instrument-sans/400.css`, `500.css` and `600.css`.
  - Layout follows `screenshots/final-light.png`. The header shows the date as "Wednesday, 16 December", a one-line subtitle, and the sprint or week bar.
  - Toolbar: a project filter with "All projects" and each project, a moon or sun toggle, and settings.
  - Grid: a 160 px row-label column plus three lanes.
  - The project tag reads "No project" when `project` is null. When `alsoIn > 0`, append "Also in N more project(s)" in muted text.
  - Keyboard: J and K move focus between cards, Enter opens, / focuses the project filter search, P opens the project filter.
  - `SignIn` offers "Use my GitHub CLI login" (`token_from_gh_cli`) or a pasted token. It verifies the token with the viewer query before saving.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Then `npm run tauri dev`, sign in, and compare the window against `screenshots/final-light.png` and `final-dark.png`. Check spacing, colours, the type and the icons. Note any differences and fix them before committing.
- [ ] **Step 5: Commit** with "feat: board view with Daylight and Night shift themes".

---

### Task 9: Table view

**Files:**
- Create: `src/ui/table/TableView.tsx`; modify `src/ui/Header.tsx` (Board / Table switch) and `src/ui/App.tsx`
- Test: `src/ui/table/TableView.test.tsx`

**Interfaces:**
- Consumes: `Board`, `Card`, `Settings.view`, `Settings.tableHiddenColumns`, `sizeLabel` and `dueSignal`.
- Produces: `<TableView board={Board} hidden={string[]} onHiddenChange={(cols: string[]) => void} onOpen={(url: string) => void} />`. The column ids are `title`, `project`, `status`, `size`, `priority`, `target`, `pull`, and `updated`.

- [ ] **Step 1: Write the failing tests.**
  - The groups render in the order In progress, Next, Done. Done starts folded, showing only its header and count.
  - Within each group, bug rows come first.
  - The parent row has an expand control, and expanding it shows its sub-issue rows indented.
  - Clicking the "Target date" header sorts ascending, nulls last; clicking it again sorts descending.
  - `hidden: ['updated']` gives no "Updated" header. Toggling it in the Columns menu calls `onHiddenChange` with `[]`.
  - The status column shows the project's own option text (for example `'Ready'`), not the lane.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** following `screenshots/table-light.png`. The title cell's contents sit in an inner flex `div`, never `display:flex` on the `td` (this kept the row lines aligned in the mockup). The pull request column shows `#525` with "Checks failing" or "Checks running".
- [ ] **Step 4: Run, then check visually** in `tauri dev` against `table-light.png` and `table-dark.png`.
- [ ] **Step 5: Commit** with "feat: table view".

---

### Task 10: Menu-bar tray and the "Your day" panel

**Files:**
- Create: `src-tauri/src/tray.rs`, `src-tauri/icons/tray.png`, `src-tauri/icons/tray-attention.png`, `panel.html`, `src/ui/panel/main.tsx`, `src/ui/panel/YourDay.tsx`; modify `tauri.conf.json` (second window `panel`: `visible: false`, `decorations: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`, width 560), `vite.config.ts` (multi-page input) and `lib.rs`
- Test: `src/ui/panel/YourDay.test.tsx`

**Interfaces:**
- Consumes: `useMyWork` (it shares the store and cache, so the panel needs no second fetch path), `Board`.
- Produces:
  - `<YourDay board={Board} lastUpdated={string|null} onOpen={...} onOpenMain={() => void} onQuit={() => void} />`
  - The Rust command `tray_set_attention(on: bool)`
  - The panel shows on a tray click, positioned with `tauri-plugin-positioner` `Position::TrayCenter`, and hides on blur
  - Vibrancy via `window_vibrancy::apply_vibrancy(&panel, NSVisualEffectMaterial::Popover, None, Some(16.0))`

- [ ] **Step 1: Write the failing tests.**
  - The heading is `'Your day'`. The weekday chips are M T W T F, with today's chip having `aria-current="date"`.
  - The lane headings are `'Next'`, `'Doing'` and `'Done'`. The Doing lane has the class `cur`.
  - Each lane shows at most 3 cards, picked from all rows (bugs, work, reviews) by urgency: checks failing, overdue, bug, due soon, review, then the rest. When there are more, the lane shows `'+N more'` with the exact count.
  - The legend lists each project present, with its colour mark.
  - No element shows a lane total count as a large number (assert there's no `.count-tile`; the user rejected count tiles).
  - The footer contains `'Open Dayline'` with the shortcut hint `'⌘⇧M'`, `'Updated 2 min ago'` (for `lastUpdated` 2 minutes before `now`), and a Quit button.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** following `screenshots/panel-day-light.png` and `panel-day-dark.png`.
  - The panel page sets a transparent body so the vibrancy shows.
  - Make `tray.png` and `tray-attention.png` from the Octicon `issue-tracks` SVG at 22 pt, as template images; the attention image adds a 6 pt dot at top right.
  - The main window calls `tray_set_attention(board.needsYou > 0)` after each refresh.
- [ ] **Step 4: Run, then check visually** by clicking the tray icon in `tauri dev`. Check the panel in both macOS appearances against the mockups.
- [ ] **Step 5: Commit** with "feat: menu-bar Your day panel".

---

### Task 11: Notifications, global shortcut and settings screen

**Files:**
- Create: `src/notify/diff.ts`, `src/ui/settings/SettingsView.tsx`; modify `lib.rs` (register `tauri-plugin-notification` and `tauri-plugin-global-shortcut` with `CmdOrCtrl+Shift+M`, which shows and focuses the main window) and `useMyWork.ts` (call the diff after each successful refresh)
- Test: `src/notify/diff.test.ts`, `src/ui/settings/SettingsView.test.tsx`

**Interfaces:**
- Consumes: `Board`, `Settings`, `guessLane`, `ProjectMeta.statusFields`.
- Produces:
  - `diffForNotifications(prev: Board | null, next: Board, prefs: Settings['notifications']): { title: string; body: string; url: string }[]`
  - `<SettingsView settings={Settings} projects={ProjectMeta[]} onChange={(s: Settings) => void} onSignOut={() => void} />`

- [ ] **Step 1: Write the failing tests.**
  - `diffForNotifications`:
    - `prev === null` gives `[]`, so the first load never sends a burst.
    - A card whose signal changed to `checks_failing` gives `{title:'Checks failed', body:'#510 TextField', url}`.
    - A new `requested` review gives `{title:'Review requested', body:'#583 Seed demo data, from Sam Rivera'}`.
    - A card newly `overdue` gives `{title:'Overdue', body:'#598 Onboarding checklist copy'}`.
    - Each kind is suppressed when its pref is false.
    - An unchanged board gives `[]`.
  - `SettingsView`:
    - It shows the four "What counts as mine" checkboxes with labels `'Assigned to me'`, `'Pull requests waiting for my review'`, `'Created by me'` and `'Mentions me'`.
    - For each project and each status field, it lists every option with a Next / In progress / Done select. The preselected value comes from `guessLane` when there's no saved mapping, and changing one calls `onChange` with the mapping saved.
    - It has a "Done covers the last N days" number input (min 1, max 30).
    - It has the three notification toggles and a theme select (System, Daylight, Night shift).
    - "Sign out" calls `onSignOut`, which deletes the Keychain token.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Send notifications with `sendNotification` from `@tauri-apps/plugin-notification`. Request permission on first need.
- [ ] **Step 4: Run** `npm test && npm run typecheck && cargo test --manifest-path src-tauri/Cargo.toml`. Expected: all PASS. Then `npm run tauri build` produces `Dayline.app` under `src-tauri/target/release/bundle/macos/`.
- [ ] **Step 5: Final check.**
  - Open the built app.
  - Sign in with the GitHub CLI login.
  - Confirm the board, table and panel show real data.
  - Confirm ⌘⇧M opens the window.
  - Toggle the Mac's appearance and confirm both themes.
  - Turn Wi-Fi off and refresh: you should see "Offline, showing data from HH:MM".
- [ ] **Step 6: Commit** with "feat: notifications, shortcut and settings".
