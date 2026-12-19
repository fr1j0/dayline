# Saved view as one chip, with a hover panel

## Why

Saved views cost the board's header space twice:

- **A row of their own.** Up to six saved-view chips sit on a line under the command bar and push the board down, even when there is only one view.
- **Repeated in the bar.** An applied view shows as a bookmark chip and then each of its filters again as separate chips, so three chips describe one state and leave little room to type.

The goal is to give the board that row back and let one chip stand for one saved view.

## Goals

- No saved-view row under the bar.
- An applied view takes one chip in the bar. Its filters are not listed again beside it.
- A view's filters can still be seen, and removed, without leaving the bar.
- Switching views and managing them (make default, rename, reorder, delete) still work.
- "Save" and "saved" read as the same thing.

## Non-goals and anti-goals

- No change to what a view stores, to filtering itself, or to the mini view.
- No horizontal scrolling of filter chips: everything the view holds is visible when the panel is open.
- No emoji or one-off icons: Octicons only, as in the rest of the app.
- No animated or resizing hover effects (the user ruled those out for cards).

## Approaches considered

1. **One chip, panel on hover (picked by the user).** The bar shows only the view chip. Resting the pointer on it opens a panel with the view's filters and the other views.
2. **One chip, panel on click.** The same, but it only opens on a click. Steadier, but the user preferred hover.
3. **View switcher at the start of the bar.** A "🔖 View ⌄" button, a divider, then the view's filters as normal chips. Nothing is repeated, but the filters still take room in the bar.

The user tried approaches 1 to 3 in a clickable prototype and picked 1.

## Design

### The bar

- **No view applied:** unchanged. The bar shows the filter chips and the input.
- **A view applied:** one chip with Octicon `star-fill`, the view's name, `chevron-down` and `x` (which clears the view, as today). The view's own project and filter chips are not shown in the bar.
- **The view edited** (its filters changed after applying it): a small accent dot on the chip. Only the filters that differ from the view appear after it as ordinary chips, e.g. `[bug Bugs ×]`. A filter the view had and that was removed shows in the panel only.
- **The save button** at the bar's right stays an outline `star`, and the naming prompt keeps its `star` icon. A saved view's chip shows the filled `star-fill`, so "save" and "saved" read as the same thing (today the chip shows a `bookmark`). The user compared bookmark, star, pin, filter, sliders and stack in the bar and picked the star; the bookmark felt dated. The naming flow is unchanged: click, edit the suggested name, Enter to save, Esc to cancel.

### The panel

- **Opens on hover**, after a short pause (about 150ms) so crossing the chip on the way to the input does not open it. It stays open while the pointer moves from the chip into the panel and closes shortly after the pointer leaves both.
- **Also opens on click, or on Enter or Space with the chip focused**, for the keyboard and trackpad taps. Esc closes it and returns focus to the chip.
- The chip takes a slightly stronger tint while the panel is open.
- It uses the app's menu surface (`.menu` look: `--pop`, `--sh-pop`, `--r-card`). Section dividers must be visible in dark mode too.

Contents, top to bottom:

1. **"Filters in this view"**: the view's project and filters as chips, each removable, wrapping onto new lines. With the view edited, the label row shows "Edited" at the right, an added filter is outlined in the accent colour, and two buttons appear under the chips: **Save changes** (`check`) and **Save as new view** (`plus`).
2. A divider.
3. **"Switch to"**: the other saved views, each with an outline `star`, its name and its ⌥ shortcut. Clicking one applies it. The row under the pointer shows a `kebab-horizontal` button opening that view's menu: Make default, Rename, Move up, Move down, Delete. These are the actions the row chips had.

### What stays

- ⌥1–9 to apply a view, and the "Views" group in the command bar's list.
- The default view, and what is saved with a view.

## Left to the builder

- The exact hover delays, the panel's width (about 300px) and its placement and flipping near the window's edge, using the existing popover placement helper.
- How renaming works from the panel (inline in the row, or reusing the bar's naming prompt).
- Moving the existing `ViewChips` menu and its tests into the panel, and removing the saved-view row and its CSS.
- The "Views" group in the command bar's list also moves from `bookmark` to `star`, so every saved view looks the same.
- Tests for: the bar showing one chip for an applied view with `star-fill`, the edited dot and difference chips, the panel opening on hover and on click and Enter, Esc closing it, and switching and managing views from it.
