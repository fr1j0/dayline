# Settings Restyle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings uses the app's own header, cards, switch and segmented controls, with no legends.

**Architecture:** `SettingsView.tsx` keeps its data flow (`settings`, `onChange`) and swaps its markup. Two small local components, `Switch` and `Segmented`, wrap native inputs. Styles live in `theme.css` under `.settings`.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, Chromium layout harness.

**Spec:** `docs/superpowers/specs/2026-12-19-settings-restyle-design.md`

## Global Constraints
- Copy stays as it is today: section names, labels, the lanes hint, "Back to board", "Could not sign out. Try again."
- Only Octicons from `Icon`. Type scale, 4px rhythm, radius tokens and the opacity allowlist come from `theme.rules.test.ts`.
- No `fieldset` or `legend` in Settings.

## Review Focus
1. In WebKit every section heading sits inside its card. Chromium can't show this; the no-legend test guards it.
2. Keyboard: Tab reaches each switch and segmented group, the arrows move within a group, and the focus ring is visible.
3. Night shift: the switches, the lane washes and the selected segment all read clearly on `--card`.
4. A long status option or project name wraps or ellipsizes without pushing the segmented control out of the card at 820px.
5. Typing a day count and leaving the field still saves or reverts as before; the − and + buttons stop at 1 and 30.

---

### Task 1: Markup, controls and tests

**Files:** Modify `src/ui/settings/SettingsView.tsx`, `src/ui/settings/SettingsView.test.tsx`

- [ ] **Step 1: Update the tests first.**
  - Switches: `getByRole('switch', { name })` replaces `checkbox`, inside groups named "What counts as mine" and "Notifications".
  - Lanes: `getByRole('radiogroup', { name: 'Status: Backlog' })`, checked radio named Next / In progress / Done. A change is a click on a radio.
  - Days: a spinbutton plus buttons "Fewer days" / "More days", clamped at 1 and 30.
  - Theme: radiogroup "Theme" with radios System / Daylight / Night shift.
  - Back: a button named "Back to board".
  - New test: no `legend` or `fieldset` in the container; every `.st-sec` has an `h2` as its first child.
  - New test: the field label shows once per field when a project has more than one.
- [ ] **Step 2: Run them.** `npx vitest run src/ui/settings/SettingsView.test.tsx` — Expected: FAIL (no switch or radiogroup roles).
- [ ] **Step 3: Implement.** `Switch({ label, checked, disabled, sub, onChange })` and `Segmented({ name, label, options, value, onChange, lane? })` (both local); `Brand` from `Header`; days stepper buttons.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: settings use the app's switch and segmented controls`

### Task 2: Styles

**Files:** Modify `src/ui/theme.css`, `src/ui/theme.rules.test.ts`

- [ ] **Step 1: Write the rules tests.** `.st-sw` has `appearance: none`; `.st-seg` uses `--lane-*-pill` for checked lane segments; `.st-num` hides the native spinner; no `opacity` in `.st-*` rules.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write the styles.** `.st-*` per the spec. Remove the legend float rules, `.st-select` and `.st-check`.
- [ ] **Step 4: Run** the rules tests and the full `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `style: settings in the app's own look`

### Task 3: Check it in a browser and add a changeset

- [ ] Add `.changeset/settings-restyle.md` (patch): "Settings now look like the rest of Dayline: the app's switches and segmented controls, lanes in their colours, and every section heading inside its card."
- [ ] Run `npm run test:layout`, and screenshot `?view=settings` in light and dark at 1180 and 820 wide. Expected: matches the mockup.
- [ ] **Commit** `chore: changeset for the settings restyle`
