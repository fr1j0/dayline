# GitHub filter syntax Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the expanded view's command bar take GitHub Projects' filter syntax as chips, matched against the cards already loaded.

**Architecture:**
- **Pure rules in `src/rules`:**
  - `query.ts` parses one qualifier and splits pasted text.
  - `queryMatch.ts` resolves fields for each project and matches a card.
  - `querySuggest.ts` builds field and value suggestions.
- **`filters.ts`** gains `query` on `ViewTokens`, and `filterBoard` applies qualifiers.
- **`CommandBar.tsx`** renders qualifier chips, commits, pastes and edits them, and shows the reason for a chip it can't apply.
- **Settings** persist `query` the way they persist `filters`.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library (jsdom), Playwright layout suite (`npm run test:layout`), Changesets.

**Spec:** `docs/superpowers/specs/2026-12-19-github-filter-syntax-design.md`

## Global Constraints

- The syntax is GitHub's own, case-insensitive:
  - `field:value`, with commas for OR and separate chips for AND;
  - `-` to exclude, `no:field` and `has:field`;
  - `>`, `>=`, `<`, `<=`, `a..b` (with `*` for an open end);
  - `@me`, `@today`, `@today±N(d|w)`, `@current`, `@next`, `@previous`;
  - `is:` issue, pr, open, closed, merged, draft.
- Field names are each project's own (lowercase, spaces become `-`), plus the aliases `status`, `iteration`, `target`, `target-date`, `priority`, `size`, `estimate`. Item fields: `label`, `repo`, `type`, `assignee`, `state`, `reason`, `updated`, `last-updated`, `is`.
- A card's values come from its own project (`cardValues(card)`).
- A review card has no assignees.
- A qualifier no project on the board can evaluate stays as a chip and is not applied. It has no fill, a 1px dashed `--due` border and the Octicon `alert` icon in `--due`. With focus, the border is solid `--ac`, and the list shows "`<text>` isn't applied: `<reason>`" with key hints Enter Edit, Delete Remove, Esc Close. There is no strike-through and no hover tooltip.
- The highlighted suggestion wins Enter on plain words. A last group "Search" holds `Titles containing “…”`. Text containing `field:` commits as a qualifier on Enter.
- Mine stays as it is: qualifiers filter what is loaded, and loading still follows `wantsWholeBoard(filters)` only.
- Octicons only. Spacing on the 4px rhythm. Nothing above the board pushes content down: chips stay in `.toks`.
- Older saved views and stored settings without `query` load unchanged.
- Add a minor changeset. No AI attribution in commits or PRs.

## Review Focus

1. **Quoted values with spaces or commas** (`status:"In review"`, `label:"needs, triage"`). These must split, chip and match as one value. The tests are in Task 1.
2. **Cards with no project** (`project: null`) under project-field qualifiers. `no:status` matches, `status:x` doesn't, and nothing throws. Tests in Task 2.
3. **Exclusion with several values.** `-label:bug,ui` drops a card that has either label, as on GitHub. Tests in Task 2.
4. **Relative dates near midnight and in other time zones.** `@today` is the local date, as `localDate` gives it, never UTC. Tests in Task 2.
5. **Many chips in a narrow window.** At 820px the input keeps its room, and the chips clip inside `.toks` rather than wrapping or pushing the board down. Layout check in Task 6.

---

### Task 1: Parse qualifiers and split pasted text

**Files:**
- Create: `src/rules/query.ts`
- Test: `src/rules/query.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Op = '=' | '>' | '>=' | '<' | '<=' | 'range'
  export interface Qualifier {
    text: string                 // normalised GitHub text, as the chip shows it
    kind: 'field' | 'has' | 'no' | 'title'
    field: string                // lowercased field name ('' for title)
    negated: boolean
    op: Op
    values: string[]             // OR'd; quotes removed; for 'range' exactly [from, to], '*' for an open end
    error: string | null         // a syntax problem, in words, e.g. "A value is missing after “label:”"
  }
  export function splitQuery(text: string): string[]     // pasted text → chip texts, quotes kept intact
  export function parseQualifier(text: string): Qualifier
  export function looksLikeQualifier(text: string): boolean   // has an unquoted ':' before any space
  ```

- [ ] **Step 1: Write the failing tests**
  - `splitQuery('label:bug -status:"In review"  iteration:@current fix login')` →
    `['label:bug', '-status:"In review"', 'iteration:@current', 'fix', 'login']`
  - `splitQuery('label:"needs, triage",ui')` → `['label:"needs, triage",ui']`
  - `parseQualifier('-status:"In review"')` → `{ kind: 'field', field: 'status', negated: true, op: '=', values: ['In review'], error: null, text: '-status:"In review"' }`
  - `parseQualifier('label:bug,ui').values` → `['bug', 'ui']`
  - `parseQualifier('label:"needs, triage",ui').values` → `['needs, triage', 'ui']`
  - `parseQualifier('estimate:>=3')` → `op: '>='`, `values: ['3']`
  - `parseQualifier('target:2026-12-01..*')` → `op: 'range'`, `values: ['2026-12-01', '*']`
  - `parseQualifier('no:assignee')` → `kind: 'no'`, `field: 'assignee'`. `parseQualifier('has:label')` → `kind: 'has'`.
  - `parseQualifier('Label:Bug').field` → `'label'`. Values keep their case.
  - `parseQualifier('label:')` → `error: 'A value is missing after “label:”'`
  - `parseQualifier('"date picker"')` → `kind: 'title'`, `values: ['date picker']`
  - `parseQualifier('  label:bug ').text` → `'label:bug'`
  - `looksLikeQualifier('label:b')` is true. `looksLikeQualifier('fix login')` is false. `looksLikeQualifier('"a:b"')` is false.

- [ ] **Step 2: Run the tests and watch them fail**
  Run: `npx vitest run src/rules/query.test.ts`
  Expected: FAIL, `query.ts` not found.

- [ ] **Step 3: Implement `query.ts`**
  - Write a small character scanner that tracks quotes.
  - Values split on commas outside quotes.
  - The operator prefix is read before the value. A range is `a..b`.

- [ ] **Step 4: Run the tests**
  Run: `npx vitest run src/rules/query.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/rules/query.ts src/rules/query.test.ts && git commit -m "feat: parse GitHub filter qualifiers"`

### Task 2: Match a card, and say why a qualifier can't apply

**Files:**
- Create: `src/rules/queryMatch.ts`
- Test: `src/rules/queryMatch.test.ts`

**Interfaces:**
- Consumes: `Qualifier` and `parseQualifier` from Task 1; `cardValues` (`src/rules/signal.ts`); `localDate`, `addDays` (`src/rules/time.ts`); `Card`, `ProjectMeta` (`src/domain/types.ts`).
- Produces:
  ```ts
  export interface QueryContext { projects: ProjectMeta[]; viewer: string; today: Date }
  export const slugField: (name: string) => string        // "Due date" → "due-date"
  /** Why no project on the board can evaluate it, in words, or null when it applies. */
  export function qualifierProblem(q: Qualifier, ctx: QueryContext): string | null
  /** True when the card matches. Call only for qualifiers whose problem is null; a field this card's project lacks counts as empty. */
  export function matchQualifier(card: Card, q: Qualifier, ctx: QueryContext): boolean
  ```

- [ ] **Step 1: Write the failing tests**
  The fixtures follow `CardDetail.test.tsx`. The project is `p1`, with:
  - `statusFields` named "Status" and "Bug Status";
  - an iteration field "Sprint" with Sprint 13, 14 and 15, where 14 contains today (2026-12-16);
  - "Due date" as the target date field;
  - "Priority" with options P0, P1 and P2;
  - estimate field "Points".

  These cases must hold:
  - `status:"In review"` matches a card whose `values.status.option` is "In review", case-insensitively. `bug-status:Done` matches when `values.status.fieldName` is "Bug Status".
  - `-label:bug,ui` drops a card labelled `ui` and keeps one labelled `docs`.
  - `label:a label:b` (two qualifiers) needs both. Write this one as a filterBoard-free double call.
  - `iteration:@current`, `sprint:@current` and `iteration:"Sprint 14"` match an item on Sprint 14. `@next` matches Sprint 15, `@previous` matches Sprint 13.
  - `due-date:<@today` and `target:<@today` match a target of 2026-12-15. `target:2026-12-01..2026-12-31` matches 2026-12-20. `target:*..2026-12-01` doesn't.
  - `@today-7d` is 2026-12-09 in local time. Test it with `today = new Date(2026, 11, 16, 0, 30)`.
  - `estimate:>=3` matches 3 and not 2. `priority:P0,P1` matches P1.
  - `assignee:@me` uses `ctx.viewer`. A review card (`row: 'reviews'`) doesn't match `assignee:anyone`, and does match `no:assignee`.
  - `is:pr`, `is:open`, `is:draft` (via the item's own pull `isDraft`), and `reason:"not planned"`.
  - A title qualifier (`"date picker"` or `cache`) matches when the title contains it, case-insensitively. `-cache` excludes those.
  - `updated:>@today-7d` and `last-updated:7days`.
  - A card with `project: null`: `no:status` is true, `status:Todo` is false, `has:iteration` is false, and nothing throws.
  - `qualifierProblem(parseQualifier('milestone:v2'))` → "Dayline doesn't read milestones". For `lable:bug` it is "No field called “lable” on these projects". It is null for `sprint:@current` when any project has a field named Sprint. It returns the parse `error` when there is one.

- [ ] **Step 2: Run the tests and watch them fail**
  Run: `npx vitest run src/rules/queryMatch.test.ts`
  Expected: FAIL, the module is missing.

- [ ] **Step 3: Implement `queryMatch.ts`**
  - **Resolve the field from the card's project:**
    - an alias, or a `slugField` of the meta's field names: iteration, target date, priority, size, estimate, and each status field;
    - then the item fields.
  - **Compare values case-insensitively.**
  - **Dates** are ISO `YYYY-MM-DD` strings and compare as strings.
  - **Iterations:**
    - Pick by the start date and `durationDays` around `localDate(today)`.
    - `@next` and `@previous` are the neighbours in start order.
  - **Multi-value fields** (labels, assignees): the qualifier matches when any value matches.
  - **Negation** inverts the whole match.

- [ ] **Step 4: Run the tests**
  Run: `npx vitest run src/rules/queryMatch.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `feat: match GitHub filter qualifiers against a card`

### Task 3: Tokens, filtering and persistence

**Files:**
- Modify: `src/rules/filters.ts`, `src/state/settings.ts`, `src/state/useMyWork.ts`, `src/preview/main.tsx`
- Test: `src/rules/filters.test.ts`, `src/state/settings.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `ViewTokens.query?: string[]`
  - `Settings.query: string[]`, default `[]`
  - `FilterContext` gains `projects: ProjectMeta[]` and `viewer: string`
  - `filterBoard(board, filters, ctx, query: readonly string[] = [])`
  - `knownQuery(value: unknown): string[]`

- [ ] **Step 1: Write the failing tests**
  - `filterBoard` with `query ['label:bug', 'milestone:v2']` keeps only the `bug` cards. The milestone is ignored.
  - `filterBoard` with `query []` returns the board unchanged.
  - `sameTokens` is false when only the query differs. Query order doesn't matter.
  - `viewDiff` reports `queryAdded` and `queryRemoved`.
  - `suggestName` with only a query uses the first qualifier's text.
  - `validViews` keeps the string entries of `query` and drops anything else.
  - A view stored without `query` loads with `[]`.
  - `mergeSettings({ version: 3, query: ['label:bug', 3] })` → `query: ['label:bug']`.
  - `withOpeningView` carries the default view's query.

- [ ] **Step 2: Run the tests and watch them fail**
  Run: `npx vitest run src/rules/filters.test.ts src/state/settings.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - `filterBoard` parses each query string once and skips any with a `qualifierProblem`. A card must match every remaining qualifier and every quick filter.
  - `ViewDiff` gains `queryAdded: string[]` and `queryRemoved: string[]`.
  - Settings store `query` next to `filters`, in `mergeSettings`, `withOpeningView` and the tokens-to-settings mapping.
  - `useMyWork` passes `query`, `projects` and `viewer` from the snapshot.
  - The preview reads `?q=` as a list split by `splitQuery`.

- [ ] **Step 4: Run the full suite and typecheck**
  Run: `npx vitest run; echo $?` and `npx tsc --noEmit`
  Expected: exit 0, clean.

- [ ] **Step 5: Commit**
  `feat: views keep GitHub filter qualifiers, and the board applies them`

### Task 4: Suggestions as you type

**Files:**
- Create: `src/rules/querySuggest.ts`
- Test: `src/rules/querySuggest.test.ts`

**Interfaces:**
- Consumes: `QueryContext`, `slugField` (Task 2); `fuzzyMatch` (move it from `CommandBar.tsx` to `src/rules/fuzzy.ts` and re-export it, so the rules don't import the UI).
- Produces:
  ```ts
  export interface QuerySuggestion { insert: string; label: string; hint?: string; icon: 'filter' | 'iterations' | 'calendar' | 'tag' | 'person' }
  /** Fields for a partial name; values once the text has "field:". Empty for plain words. */
  export function querySuggestions(input: string, cards: Card[], ctx: QueryContext): { group: string; list: QuerySuggestion[] }
  ```

- [ ] **Step 1: Write the failing tests**
  - `pri` → group `Fields`. The first suggestion is `{ insert: 'priority:', hint: 'P0, P1, P2' }`, followed by `no:priority` and `has:priority`.
  - `iteration:` → group `Iteration` (the field's display name). The order is `iteration:@current` (hint `Sprint 14 · ends <weekday day month>`), `iteration:@next` (hint `Sprint 15`), `iteration:@previous`, then `iteration:"Sprint 14"` and so on.
  - `label:b` lists only labels present on the cards that start with or fuzzy-match `b`, quoted when they contain a space.
  - `-label:` keeps the `-` in every `insert`.
  - `assignee:` lists `@me` first, then logins on the cards.
  - `fix login` → empty list.
  - At most `PER_GROUP` values.

- [ ] **Step 2: Run the tests and watch them fail**
  Run: `npx vitest run src/rules/querySuggest.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `querySuggest.ts`**

- [ ] **Step 4: Run the tests**
  Run: `npx vitest run src/rules`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `feat: suggest GitHub filter fields and values from the board`

### Task 5: The command bar

**Files:**
- Modify: `src/ui/CommandBar.tsx`, `src/ui/App.tsx` (pass `cards` and `queryContext`), `src/preview/main.tsx`
- Test: `src/ui/CommandBar.test.tsx`, `src/ui/App.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–4.
- New props:
  - `CommandBarProps.cards: Card[]`, the shown board's cards, for value suggestions;
  - `CommandBarProps.queryContext: QueryContext`.

- [ ] **Step 1: Write the failing tests**
  - Typing `label:bug` then Enter calls `onTokens` with `query: ['label:bug']`. The input empties, and a chip with text `label:bug` and name `Remove label:bug` appears.
  - Typing `pri` and pressing Enter on the highlighted `priority:` puts `priority:` in the input. It makes no chip and the list stays open.
  - Typing `cache` with an item #427 titled "Cache…": the highlighted option is still `#427 …`, and the last group "Search" has `Titles containing “cache”`. Choosing it adds the chip `cache`.
  - Pasting `label:bug -status:Done milestone:v2` adds three qualifiers in that order and leaves the input empty.
  - The `milestone:v2` chip has class `q-off` and an accessible description "isn't applied: Dayline doesn't read milestones". Focusing it opens the list with that text, and the key hints become Edit, Remove, Close.
  - Enter on a focused chip removes it and puts its text in the input. Delete removes it.
  - Backspace in an empty input removes the last qualifier.
  - With an applied saved view, an added qualifier shows beside the view chip, through `viewDiff().queryAdded`.

- [ ] **Step 2: Run the tests and watch them fail**
  Run: `npx vitest run src/ui/CommandBar.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - **Groups:** add `'Fields'` and the field-name group ahead of today's groups when `querySuggestions` returns any, and `'Search'` last when the query is plain words.
  - **Enter:** with no option highlighted, or when `looksLikeQualifier(query)` and the text parses without error, commit a chip.
  - **Paste:** an `onPaste` handler splits with `splitQuery` when the pasted text holds a qualifier.
  - **Chips:** render `span.tok.q` (with the `filter` icon) or `span.tok.q.q-off` (with the `alert` icon) with `tabIndex={0}` and `aria-describedby` for the reason.
  - **Backspace:** add qualifiers to `removable`.
  - **Animation:** add `query` to the `useFlip` key.

- [ ] **Step 4: Run the full suite and typecheck**
  Run: `npx vitest run; echo $?` and `npx tsc --noEmit`
  Expected: exit 0, clean.

- [ ] **Step 5: Commit**
  `feat: type and paste GitHub filters in the command bar`

### Task 6: Styles, layout, changeset

**Files:**
- Modify: `src/ui/theme.css`, `src/ui/theme.rules.test.ts`, `scripts/layout/run.ts`
- Create: `.changeset/github-filters.md`

- [ ] **Step 1: Write the failing style test**
  - `.tok.q-off` has `1px dashed var(--due)`.
  - `.tok.q-off > .ic` (or its own icon rule) has `color: var(--due)`.
  - `.tok.q-off:focus-visible` has a solid `var(--ac)` border or outline.
  - `.sg-why` gap and padding are on the 4px rhythm.
  - No `line-through` appears in any `.tok` rule.

- [ ] **Step 2: Run it and watch it fail**
  Run: `npx vitest run src/ui/theme.rules.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Add the CSS**, as in the approved mockup (gf-warn-dark, gf-warn-light).

- [ ] **Step 4: Layout scenario**
  - In `scripts/layout/run.ts`, add a step at 820×520: load the preview with `?q=label:bug -status:Done iteration:@current milestone:v2 priority:P0,P1 estimate:>=3`.
  - Check that the `.cmd` row keeps one line, the input is at least 120px wide, `.toks` clips, and the board's top doesn't move.
  - Run: `npx tsc --noEmit -p scripts/layout && npm run test:layout`
  - Expected: every run holds.

- [ ] **Step 5: Changeset and final checks**
  - Add the minor changeset `.changeset/github-filters.md` describing the feature in user words.
  - Run: `npx vitest run; echo $?`, `npx tsc --noEmit` and `npm run test:layout`
  - Expected: all green.
  - Then check it in Chromium, dark and light: the chips, the suggestions, the reason on focus, and filtering on the board and the table.

- [ ] **Step 6: Commit**
  `feat: style filter chips Dayline can't apply as a warning; layout check; changeset`
