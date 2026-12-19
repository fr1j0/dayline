# Saved View Chip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the saved-view row under the command bar with one chip in the bar that stands for the applied view, and a panel that opens when the pointer rests on it.

**Architecture:** A new `SavedViewChip` component renders inside `CommandBar` where the `.tok.saved` token is today. It owns the panel: hover-intent timers, click and keyboard opening, the view's filters, the edited actions and the "Switch to" list with each view's menu. The edited state comes from a new pure `viewDiff()` in `src/rules/filters.ts`, which also decides which chips the bar shows beside the view chip. The ⌥1–9 handler moves out of `ViewChips` into a `useViewShortcuts` hook called by `App` and the preview. Then `ViewChips`, the `chips` slot in `Header` and the `.hd-bar` row are deleted.

**Tech Stack:** React 19 + TypeScript, Vitest + Testing Library (jsdom), the layout runner in `scripts/layout/run.ts` (Chromium), Octicons through `src/ui/Icon.tsx`, Changesets.

**Spec:** `docs/superpowers/specs/2026-12-19-saved-view-chip-design.md`

## Global Constraints

- Octicons only, through `<Icon name=… />`. The view chip shows `star-fill`, and so does the naming prompt's leading icon. The save button keeps `star`. Rows in the panel and the "Views" group in the bar's list show `star`. No `bookmark` is left anywhere for saved views.
- No animated or resizing hover effects. The panel appears and disappears in place, with the existing `.menu` surface.
- The panel's filters wrap onto new lines and never scroll sideways.
- Hover opens after `OPEN_DELAY = 150` ms. The panel closes `CLOSE_DELAY = 200` ms after the pointer leaves both the chip and the panel.
- Click, Enter or Space on the chip toggles the panel. Esc closes it and puts focus back on the chip.
- Panel copy, exactly: "Filters in this view", "Edited", "Save changes", "Save as new view", "Revert", "Switch to", and in each view's menu: "Make default" / "Remove default", "Rename", "Move up", "Move down", "Delete".
- The panel's section divider must be visible in dark mode: use `var(--line-strong)` if it exists in `theme.css`, else add one token per theme. The design rule test forbids `opacity`.
- The type scale, the 4px rhythm and the radius tokens are enforced by `src/ui/theme.rules.test.ts`.
- Each commit: `git commit -F <file>` or `-m`, with no AI attribution. Work on `feat/saved-view-chip`, never on `main`.

**Calls made while planning, beyond the spec:**
1. "Revert" stays as a third edited action, so today's Revert is not lost.
2. Drag-to-reorder goes. Move up and Move down in each view's menu replace it.
3. The panel lists every saved view, so `MAX_CHIPS` goes.
4. The default view is marked by the word "Default" after its name in the panel. `star-fill` now means "applied", so it can't also mean "default".
5. While a view is edited, the panel shows the current filters: the view's own, plus any added ones outlined in the accent colour. A removed filter simply isn't listed.
6. The view's Board/Table and card size never get a chip. A difference in either still counts as edited.

## Review Focus

1. **A long view name:** the chip ellipsizes at 200px, and the panel row ellipsizes inside the 300px panel. Test in Task 3.
2. **The applied view deleted from its own panel:** the chip goes, the panel closes, and focus lands in the input rather than on `body`. Test in Task 4.
3. **The panel near a narrow window's edge:** it flips or clamps inside the window through `usePopoverPlacement`. Layout check in Task 6.
4. **Bar suggestions and the panel at once:** opening one closes the other, so two popovers never overlap. Test in Task 4.
5. **Backspace in an empty input with a view applied:** it removes the last difference chip first, then the view itself. Test in Task 4.

---

### Task 1: `viewDiff`, what an applied view changed

**Files:**
- Modify: `src/rules/filters.ts` (next to `sameTokens`, around line 105)
- Test: `src/rules/filters.test.ts`

**Interfaces:**
- Produces: `export interface ViewDiff { edited: boolean; project: boolean; added: FilterKey[]; removed: FilterKey[] }` and `export function viewDiff(view: ViewTokens, tokens: ViewTokens): ViewDiff`.

- [ ] **Step 1: Write the failing tests** in a `describe('viewDiff')`:
  - `viewDiff({view:'board',project:'P',filters:['needsMe']}, same)` → `{ edited:false, project:false, added:[], removed:[] }`.
  - tokens with filters `['needsMe','bugs']` → `added:['bugs'], removed:[], edited:true`.
  - tokens with filters `[]` → `removed:['needsMe'], edited:true`.
  - tokens with project `'Q'` → `project:true, edited:true`.
  - tokens with view `'table'` only → `edited:true, project:false, added:[], removed:[]`.
  - Filter order is ignored: `['a','b']` vs `['b','a']` (use real keys `review`, `bugs`) → `edited:false`.
- [ ] **Step 2: Run** `npx vitest run src/rules/filters.test.ts`. Expected: FAIL, `viewDiff` is not exported.
- [ ] **Step 3: Implement `viewDiff`.** `edited` is `!sameTokens(view, tokens)`. `added` and `removed` keep `FILTER_KEYS` order.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: viewDiff, what an applied view changed`.

### Task 2: `useViewShortcuts`, ⌥1–9 without the chip row

**Files:**
- Create: `src/ui/useViewShortcuts.ts`
- Create: `src/ui/useViewShortcuts.test.tsx`
- Modify: `src/ui/shortcuts.ts` (`handledIn` union and the ⌥1–9 row: `'ViewChips'` → `'App'`)

**Interfaces:**
- Produces: `export function useViewShortcuts(views: readonly SavedView[], onApply: (id: string) => void): void`.

- [ ] **Step 1: Write the failing tests.** Port these two tests from `src/ui/ViewChips.test.tsx`, rendered through a tiny host component that calls the hook:
  - 'applies a view in one click, and with ⌥1 to ⌥9, beyond the chips too': keep only the ⌥ part. `keyDown(document, { code: 'Digit7', altKey: true })` applies the 7th view.
  - 'leaves ⌥1 to ⌥9 alone while typing in a text field'.
  - Add: ⌥ with ⌘, Ctrl or Shift does nothing. A digit beyond the views does nothing.
- [ ] **Step 2: Run** `npx vitest run src/ui/useViewShortcuts.test.tsx`. Expected: FAIL, no module.
- [ ] **Step 3: Implement.** Move the `useEffect` from `ViewChips` (the `latest` ref and the `/^Digit([1-9])$/` match on `e.code`), using `isTyping` from `./CommandBar`.
- [ ] **Step 4: Run** the test, then `npx vitest run src/ui/shortcuts`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor: ⌥1–9 for saved views as a hook`.

### Task 3: `SavedViewChip`, the chip and its panel

**Files:**
- Create: `src/ui/SavedViewChip.tsx`
- Create: `src/ui/SavedViewChip.test.tsx`
- Modify: `src/ui/theme.css` (new `.svc*` rules after the `.tok` block, around line 280)

**Interfaces:**
- Consumes: `viewDiff` (Task 1); `usePopoverPlacement(ref, open)` from `./placement`; `FILTER_ICON` and `FILTER_LABEL`.
- Produces:
  ```ts
  export interface ViewActions {
    onApply(id: string | null): void
    onUpdate(id: string): void
    onRename(id: string, name: string): void
    onDelete(id: string): void
    onMakeDefault(id: string | null): void
    onMove(id: string, dir: -1 | 1): void
  }
  export interface SavedViewChipProps extends ViewActions {
    view: SavedView                     // the applied view
    views: SavedView[]                  // every saved view, in order
    tokens: ViewTokens
    projects: BarProject[]
    defaultViewId: string | null
    onTokens(tokens: ViewTokens): void  // removing a filter from the panel
    onSaveAsNew(): void                 // starts the bar's naming prompt
    onOpenChange?(open: boolean): void  // lets the bar close its suggestions
  }
  export const OPEN_DELAY = 150, CLOSE_DELAY = 200
  export function SavedViewChip(props: SavedViewChipProps): JSX.Element
  ```
- DOM contract, which Tasks 4 and 6 use:
  - The chip is `button.svc` with `aria-haspopup="dialog"`, `aria-expanded`, and accessible name `"<name>, saved view"`. It holds `star-fill`, the name in `.svc-n`, a `.svc-dot` when edited, and `chevron-down`.
  - A separate `button.tok-x` labelled `"Remove view <name>"` calls `onApply(null)`.
  - The panel is `div.menu.svc-pop[role=dialog]`, labelled by the chip's name.

- [ ] **Step 1: Write the failing tests** (fake timers, `fireEvent.mouseEnter`/`mouseLeave`):
  - **Opening and closing:**
    - 'opens on hover after 150ms, not before': at 149ms no dialog; at 150ms the dialog is present.
    - 'stays open moving from the chip into the panel, and closes 200ms after leaving both'.
    - 'toggles on click, Enter and Space; Esc closes it and focuses the chip'.
  - **Filters:**
    - 'lists the current filters under "Filters in this view", the project with its colour mark, each removable': removing "Needs me" calls `onTokens` without `needsMe`.
    - When edited: "Edited", the added chip has class `added`, and "Save changes", "Save as new view" and "Revert" call `onUpdate(view.id)`, `onSaveAsNew()` and `onApply(view.id)`.
    - When not edited: none of those three buttons.
  - **Switching:** 'lists the other views under "Switch to" with ⌥ shortcuts by their position in `views`, the default marked "Default"; a click applies one'.
  - **Each view's menu:**
    - It opens from its `kebab-horizontal` button.
    - Make default / Remove default call `onMakeDefault(id)` / `onMakeDefault(null)`.
    - Rename is inline: Enter saves, Esc cancels, an empty name keeps the old one.
    - Move up is disabled on the first view and Move down on the last. They call `onMove(id, -1|1)`.
    - Delete calls `onDelete(id)`.
  - **Long name (Review Focus 1):** `.svc-n` and each row's `.grow` hold the full name, and the CSS rules check below covers the clamp.
  - **Icons:** the chip renders `star-fill` and rows render `star`. Compare the innerHTML of `<Icon name=…>`, as in the YourDay tests.
- [ ] **Step 2: Run** `npx vitest run src/ui/SavedViewChip.test.tsx`. Expected: FAIL, no module.
- [ ] **Step 3: Implement `SavedViewChip`.**
  - Hover intent uses two refs of timeouts, cleared on unmount.
  - The panel is placed with `usePopoverPlacement` and anchored in a `span.svc-wrap` with `position: relative`.
  - Each view's menu reuses `ChipMenu`'s keyboard handling, moved from `ViewChips.tsx`: arrows move, Esc closes and refocuses the ⋯, Tab closes.
- [ ] **Step 4: Add the CSS and its rules test.**
  - `.svc` is a `.tok.saved` look with `max-width: 200px`, and `.svc-n` has the ellipsis.
  - `.svc[aria-expanded=true]` gets the stronger tint `color-mix(in srgb, var(--ac) 18%, var(--acbg))`.
  - `.svc-pop` is 300px wide with `padding: 0`.
  - `.svc-h` is 11px/16px, weight 600, `var(--fa)`, padding `12px 12px 8px`.
  - `.svc-fs` is a flex wrap with `gap: 4px` and padding `0 12px 12px`.
  - `.tok.added` gets `box-shadow: inset 0 0 0 1px var(--ac)`.
  - `.svc-sep` is a 1px rule in the divider token.
  - Add to `theme.rules.test.ts`:
    - `.svc` has `max-width: 200px`.
    - `.svc-fs` has `flex-wrap: wrap` and no `overflow-x`.
    - `.svc-sep` does not use `opacity`.
- [ ] **Step 5: Run** `npx vitest run src/ui/SavedViewChip.test.tsx src/ui/theme.rules.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: the saved view chip and its panel`.

### Task 4: The bar shows one chip for an applied view

**Files:**
- Modify: `src/ui/CommandBar.tsx` (props around line 84, `removable` around line 195, `.toks` around line 330, the star button around line 373, the naming icon at line 329, the Views group at line 161)
- Test: `src/ui/CommandBar.test.tsx`

**Interfaces:**
- Consumes: `SavedViewChip`, `ViewActions` (Task 3), `viewDiff` (Task 1).
- Produces: `CommandBarProps` gains `defaultViewId: string | null` and `viewActions: ViewActions`. The existing `onApplyView` stays and is the same function as `viewActions.onApply`.

- [ ] **Step 1: Write the failing tests and update the old ones.**
  - Rewrite 'shows the applied view as a token that can be removed' as 'shows an applied view as one chip, without its own project and filters beside it'. With view v1 (`P_app` + `needsMe`) applied and the same tokens, `.toks` holds the `.svc` chip only.
  - New: 'beside an edited view, shows only what was added'. With tokens `needsMe` + `bugs`, the `.toks` children are the chip and one `Bugs` token. The chip has `.svc-dot`.
  - New, Review Focus 5: 'Backspace takes the added filter first, then the view'.
  - New, Review Focus 4: 'opening the view panel closes the suggestions, and opening the suggestions closes the panel'.
  - New, Review Focus 2: 'deleting the applied view from its panel closes it and focuses the input'.
  - Update 'groups suggestions as View, Projects, Filters and Views…': the Views options use the `star` icon.
  - Update 'saves the tokens as a view from the star…': while naming, the leading icon is `star-fill`. "Save as new view" in the panel starts the same prompt.
- [ ] **Step 2: Run** `npx vitest run src/ui/CommandBar.test.tsx`. Expected: the new and updated tests FAIL.
- [ ] **Step 3: Implement.**
  - **Applied view:** render `<SavedViewChip>` for `applied`. Beside it, render the project token only when `diff.project`, and filter tokens only for `diff.added`.
  - **No view applied:** keep rendering every token as today.
  - **`removable`:** list the shown tokens in reading order, with the view first.
  - **Naming:** `onSaveAsNew` calls `startNaming`. The naming icon becomes `star-fill`.
  - **Views group:** its icon becomes `star`.
  - **Panel vs suggestions:** close the suggestions in `onOpenChange(true)`. Pass a `closeSignal` counter that increments in `show()`, and in the chip close the panel when it changes.
- [ ] **Step 4: Run** `npx vitest run src/ui/CommandBar.test.tsx src/ui/SavedViewChip.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: an applied view is one chip in the command bar`.

### Task 5: Remove the saved-view row

**Files:**
- Delete: `src/ui/ViewChips.tsx`, `src/ui/ViewChips.test.tsx`
- Modify: `src/ui/App.tsx` (imports, the `viewActions` object around line 309, the `chips` prop around line 412)
- Modify: `src/preview/main.tsx` (import at line 6, `<ViewChips>` around line 284)
- Modify: `src/ui/Header.tsx` (the `chips` prop at line 249, `.hd-bar` at line 297), `src/ui/Header.test.tsx` (lines 87 and 92)
- Modify: `src/rules/filters.ts` (remove `MAX_CHIPS`, line 34–35)
- Modify: `src/ui/theme.css` (remove `.hd-bar*`, lines 221–223, and `.vchips` through `.menu.vc-menu`, lines 339–373), `src/ui/theme.rules.test.ts` (lines 284, 494 and 495)
- Create: `.changeset/saved-view-chip.md` (minor)

- [ ] **Step 1: Wire up `App` and the preview.**
  - Pass `defaultViewId` and `viewActions` to `CommandBar`. Drop `onMoveTo` from `viewActions`.
  - Call `useViewShortcuts(shownViews, onApplyView)`.
  - Delete the `chips` prop.
- [ ] **Step 2: Delete the files, props and CSS listed above.**
  - In `Header.test.tsx`, assert the bar is the header's last row: `.hd-bar` no longer exists.
  - In `theme.rules.test.ts`, delete the `.hd-bar:empty` and `.vc-menu` assertions.
- [ ] **Step 3: Write the changeset.** "Saved views are now one chip in the command bar: rest the pointer on it to see its filters and switch views. The row of saved views under the bar is gone, so the board starts higher, and saved views use the star."
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expected: all pass, no type errors, and no `ViewChips` or `MAX_CHIPS` references.
- [ ] **Step 5: Commit** `feat: drop the saved-view row under the bar`.

### Task 6: Layout checks in Chromium

**Files:**
- Modify: `scripts/layout/run.ts` (line 239 `until: shows('.vchip.on')`; the menu checks around lines 486–506)

- [ ] **Step 1: Update the checks.**
  - Line 239 waits for `.svc` in place of `.vchip.on`.
  - Replace the "empty row under the command bar" check with: no element follows `.cmd-wrap` inside `.hd`.
  - Replace the ⋯-menu check with 'the saved view panel opens inside the window at 820×520'. Hover `.svc`, wait for `.svc-pop`, and assert its rect is within the viewport. Then open the last row's ⋯ menu and assert `opensInside(page, …, '.vc-menu', 200)` against the panel's menu class (rename `.vc-menu` to `.svc-menu`).
  - Add 'the panel's divider shows in dark mode': in the dark run, the computed colour of `.svc-sep` differs from the panel's background.
- [ ] **Step 2: Run** `npm run test:layout`. Expected: "108 runs" (or the new count), every check held.
- [ ] **Step 3: Check the look in the preview** at `preview.html?views=1&applied=v1`, light and dark: closed, hovered, edited. Compare with the approved mockups in the spec.
- [ ] **Step 4: Commit** `test: layout checks for the saved view panel`.
