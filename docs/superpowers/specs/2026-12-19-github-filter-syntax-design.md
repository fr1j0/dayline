# GitHub filter syntax in the command bar

## Why

Most of Dayline's users are engineers who already filter GitHub Projects every day. Dayline's command bar offers eight fixed quick filters. These users should be able to type the filters they already know (`label:bug -status:Done iteration:@current`) and get the same result, from the keyboard, without learning a Dayline dialect.

## Goals

- Accept GitHub Projects' filter syntax in the expanded view's command bar, for the fields Dayline already fetches.
- Turn each qualifier into a chip that reads exactly as typed, in GitHub's own text.
- Suggest fields and values as you type, from the board the user is looking at.
- Split a filter pasted from GitHub into chips.
- Let saved views keep the qualifiers.

## Non-goals

- Sort, group by, slice by, field sums, Roadmap and column limits. These may come later.
- Fetching more fields from GitHub, such as milestones, custom text fields or other date fields.
- Importing GitHub's saved project views. That is a possible next step (option C below).
- Any change to the mini view, which has no command bar.

## Anti-goals

- **A filter that applies quietly but wrongly.** A qualifier Dayline can't evaluate must never be dropped or half-applied.
- **A Dayline-only syntax** that looks like GitHub's but means something else.
- **More fetching or rate-limit pressure.** Qualifiers filter what is already loaded.
- **Losing what users have.** The eight quick filters and older saved views keep working.

## Approaches

These are the three we considered:

- **A. GitHub syntax that becomes chips (chosen).** Typed or pasted qualifiers become chips, with suggestions as you type.
  - Fits the current token UI.
  - What is applied is always visible.
  - It is the most work in the bar.
- **B. A plain query line.** The bar holds raw text and filters as you type, as on GitHub.
  - It is the closest to GitHub.
  - But it replaces the chips, and a typo filters without any sign of it.
- **C. Importing GitHub's project views only.** There is no ad hoc filtering, so on its own it is too little for power users. It works well as a later addition to A.

The user picked A.

## The design

### Typing

- **Fields, then values.** Typing a field name lists matching fields: `iter` suggests `iteration:`. After the colon, the list shows that field's values taken from the current board, such as the labels present or the iterations of the projects shown. It also lists the relative values for that field: `@current`, `@next`, `@previous`, `@today`, `@me`. Matching uses the bar's existing fuzzy match and suggestion groups.
- **Committing a chip.** Enter or Tab on a suggestion, or Enter or space after a complete `field:value`, commits the text as a chip. The chip shows the text as written, normalised only in spacing: `label:bug`, `-status:"In review"`.
- **Enter on plain words (my call).** The highlighted suggestion still wins. Jumping to an item and picking a project by typing keep working as they do today.
- **Title search (my call).** A last row, "Titles containing '…'", turns plain words or a quoted phrase into a title search chip, as plain words do on GitHub. Text with a `field:` in it commits as a qualifier chip on Enter.
- **Editing.** Backspace in an empty input removes the last chip, as today. Clicking a chip, or focusing it and pressing Enter, puts its text back in the input to edit.
- **Pasting.** A whole filter string pasted into the input splits into chips. Quoted values keep their spaces.

### Syntax, matching GitHub Projects

- **Basic form:** `field:value`. Field names and values are case-insensitive. Values with spaces are quoted.
- **Combining values:**
  - Commas inside one qualifier mean OR: `label:bug,ui`.
  - Separate chips mean AND. As on GitHub, `label:a label:b` means both labels.
- **Excluding:** `-field:value`.
- **Empty or set:** `no:field` matches items with no value, `has:field` matches items with any value.
- **Numbers and dates:** `>`, `>=`, `<`, `<=` and ranges `a..b`.
- **Relative values:**
  - `@me` is the signed-in viewer (`useMyWork`'s `viewer` login).
  - `@today`, `@today-Nd`, `@today+Nd` (also `w` for weeks) are dates relative to today, in local time.
  - `@current`, `@next`, `@previous` are iterations, taken from each project's own iteration field.
- **`is:`** takes `issue`, `pr`, `open`, `closed`, `merged` and `draft`.

### Fields and what they read

Values come from the card's own project, the same one `cardValues(card)` uses, so a card in two projects is filtered by the project it is shown in.

**Field names (my call).**
- **Each project's own names work.** They are written the way GitHub writes them: lowercase, with spaces as hyphens. This uses the names `ProjectMeta` keeps for each role (iteration, target date, priority, size, estimate and the status fields), so a filter pasted from GitHub works: `sprint:@current`, `due-date:<@today`, `bug-status:Done`.
- **Dayline's general names are aliases** for the field in each role: `status`, `iteration`, `target`, `priority`, `size`, `estimate`. `status` means whichever status field the card's lane comes from.
- **Names are resolved per project.** A name a project doesn't have is greyed out for that project's cards and never guessed. A chip is shown as broken only when no project on the board has that field.

| Qualifier | Reads |
|---|---|
| `status` | the project's Status option name |
| `label` | `item.labels` |
| `repo` | `item.repo` (`owner/name`) |
| `type` | `item.issueType` |
| `assignee` | the logins in `item.people`, on non-review cards. On a review card, `people` holds the author who asked, and Dayline doesn't fetch the pull request's assignees, so a review card counts as having none (my call): `no:assignee` matches it, and `assignee:x` doesn't |
| `iteration` | the project's iteration title, matched via `iterationId` and the project's iterations |
| `priority`, `size` | the project's option or number |
| `estimate` | the project's number |
| `target` (alias `target-date`) | the project's target date |
| `updated` | `item.updatedAt` |
| `state` | `open`, `closed` or `merged` |
| `reason` | `item.closedReason`: `completed`, `"not planned"`, `duplicate` |
| `is:` | `kind`, state, and `isDraft` from the item's own pull for a PR |

### What Dayline can't evaluate

Some qualifiers name a field Dayline doesn't fetch (`milestone:`, a custom field), have a value that can't be parsed (`target:>tomorrow`), or contain a typo (`lable:bug`).

- **The chip stays, and it isn't applied.** Its text reads normally, with no strike-through: that looked like an error, and like the `-` exclude filters. It has no fill and a 1px dashed border in `--due` (the amber of "Due soon"), with the Octicon `alert` icon in that amber where filter chips show `filter`. With focus, the border turns solid in `--ac`. Mockups: gf-warn-dark, gf-warn-light (approved).
- **With focus, the list shows the reason**, with the alert icon. The key hints change to Enter Edit, Delete Remove, Esc Close.
- **It says why.** Its accessible description gives the reason in words, such as "Dayline doesn't read milestones", and the same text shows when the chip has focus. The expanded view's rule of no hover tooltips stays as it is.
- **Saved views keep these chips too.** Nothing the user typed is lost.

### The quick filters

The eight quick filters stay as they are and are offered next to the qualifiers. They are Dayline's own ideas: Mine, for example, also covers items you created, review requests and parents of your sub-issues, so it is not `assignee:@me`. Both kinds of chip can be combined, and they AND together.

### Saved views and persistence

- **Storage.** `ViewTokens` gains `query?: string[]`, the qualifier chips' text in order. Absent means none, so older saved views and last-used tokens load as before.
- **Validation.** Like `knownFilters`, loading keeps only strings. Each string is parsed on load. Ones that can't be evaluated come back as greyed chips.
- **View comparison.** `sameTokens`, `viewDiff` and `suggestName` include qualifiers:
  - A view's chip shows qualifiers added or removed beside it, as it does for quick filters.
  - A suggested name may use the first qualifier's text.

### Where filtering happens

`filterBoard` keeps every card that matches all quick filters and all applicable qualifiers. It filters what is loaded. Whether the whole board is loaded still depends only on Mine (`wantsWholeBoard`), as today.

**Mine and qualifiers (the user's decision).** Mine stays as it is. With Mine on, `assignee:alice` or `label:bug` filters only my work, not everyone's. Mine is a visible chip, chips combine with AND, and removing Mine already loads the whole board. No qualifier triggers extra fetching.

## Constraints

- Follow the existing UI rules:
  - Octicons only.
  - Spacing on the 4px rhythm.
  - Clicks stay in the app.
  - Nothing above the board pushes content down. The chips stay in the bar's own row, as today.
- The bar stays a WAI-ARIA combobox with a listbox.
- Parsing and matching are pure functions in `src/rules`, unit-tested against GitHub's documented examples.
- This is a minor change with a changeset.

## Left to the builder

- How the parser is structured, and the internal chip type, for example `{ text, field, negated, values, ok, reason }`.
- How many value suggestions to show per field. The bar already has a per-group cap.
