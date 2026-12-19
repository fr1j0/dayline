# Expanded Peek Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A click on a card or table row in the expanded view opens the detail popover.
**Spec:** `docs/superpowers/specs/2026-12-19-expanded-peek-design.md`

## Global Constraints
- `CardPeek` is reused unchanged. `.ydp` rules stay scoped under `.yd`.
- No click on a card or row leaves the app; only explicit controls do.

## Review Focus
1. Esc with the popover open closes only the popover, not the window.
2. A popover near the bottom of the content area flips above the card and stays inside.
3. Switching between Board and Table, or the filters changing, with a popover open does not leave it pointing at a card that is gone.
4. Sub-issue rows in the table open a popover even though they have no card.
5. Folding a group or opening the Columns menu doesn't trigger a popover.

### Task 1: `ExpandedPeek` and `findPeekSource`
- [ ] Tests in `src/ui/ExpandedPeek.test.tsx`:
  - a click on `[data-peek]` opens a dialog with the item's title;
  - a click on a button inside that isn't `[data-card]` opens nothing;
  - Esc closes it, refocuses the title, and is default-prevented;
  - a mousedown outside closes it;
  - clicking the same card again closes it;
  - text selected opens nothing;
  - `findPeekSource` finds a card's item and a sub-issue's item.
- [ ] Run: FAIL (module missing). Implement `src/ui/ExpandedPeek.tsx`. Run: PASS.
### Task 2: Wire it in
- [ ] Add `data-peek` on Card (both sizes), ParentCard and table rows. Remove the table row's GitHub click, updating its tests.
- [ ] Render `ExpandedPeek` last in App's `.content`, keyed by view, so it closes on a view switch.
- [ ] Add `.yd.yd-host` CSS. Add a layout check: a card near the foot of Next opens a popover inside the window.
- [ ] Full suite and layout; changeset (minor).
