# dayline

## 0.3.1

### Patch Changes

- d393401: Settings now look like the rest of Dayline: the app's switches and segmented controls, lanes in their colours, and every section heading inside its card.

## 0.3.0

### Minor Changes

- 4f43e3c: Saved views are now one chip in the command bar: rest the pointer on it to see its filters and switch views. The row of saved views under the bar is gone, so the board starts higher, and saved views use the star.

## 0.2.3

### Patch Changes

- fd4d644: The menu bar icon is bolder, matching the line weight of the macOS icons beside it.

## 0.2.2

### Patch Changes

- 0f8578a: The mini view's columns now use the same colours as the board: blue for Next, amber for In progress and green for Done, with each column's name and count in its colour. Before, the mini view used lavender, blue and teal, so blue meant "Next" on the board but "In progress" in the mini view.
- 4045da4: In the mini view, the "needs you" highlight buttons now work per column: you can highlight Next and In progress at the same time. Before, turning one on turned the other off.
- d365af5: The mini view no longer shows hover tooltips. Clicking a card opens its preview with everything about it, and the buttons speak for themselves.

## 0.2.1

### Patch Changes

- c030ea0: The menu-bar dropdown's bottom edge no longer turns see-through. The window's frame faded its last 24px whenever the dropdown ran a little taller than the window, so the desktop showed through as a dark band; the dropdown scrolls inside itself and never fades there now.

## 0.2.0

### Minor Changes

- 0e0a2cf: The menu-bar dropdown shows what needs you in each column. A small button by Next and In progress counts its cards that need you (failing checks, reviews, late work, work due today), tinted as the most urgent, with a bell when they need different things. Press it to highlight those cards: the rest of the column fades in place, so you still see everything that's going on. Each card shows its project, and notices such as Offline sit at the foot, so the columns never move when one appears.
- 7468848: The menu-bar dropdown's columns scroll: every card in Next and In progress is there, with no "+N more". Done holds what you finished today (yesterday's, until you finish something today), and counts the week under it.
- efb328e: Clicks stay in the app. A card in the dropdown opens a preview beside it: what it is and where it lives, the whole title, its description, the plan, and its pull requests or sub-issues, the one that needs you first. Only the GitHub icon leaves the app, on the board as in the dropdown, with Copy link next to it.

### Patch Changes

- fce6db8: The whole board loads on large projects. Dayline asks GitHub two pages at a time instead of all at once, asks a page GitHub finds too heavy again in smaller parts, and treats "too many requests at once" as the rate limit it is, pausing instead of failing.
- c25feb1: The menu-bar dropdown no longer turns grey over a dark desktop or in macOS dark mode. It now has a soft morning tint, lavender to mint, and each column has a light wash of its own colour. The three columns share one height, so their "more" links line up.
- ce470af: The menu-bar dropdown no longer shows a dark band at its bottom edge.
- cf63af4: No more false "Offline" notice. The menu-bar dropdown no longer fetches the whole board it never shows, and when the expanded board cannot load everyone's work, it says so instead of calling Dayline offline.

## 0.1.2

### Patch Changes

- 24ec6cd: Keyboard shortcuts have their own button: an "A" key cap at the end of the command bar, beside ⌘K. The settings menu keeps to Settings and Quit.

## 0.1.1

### Patch Changes

- dc7a1b6: The expanded footer shows the app version at its right end, in place of the key hints, which stay in the settings menu. That menu is roomier.
