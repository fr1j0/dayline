# The table's expanded row (design, short)

**Why.** In the table, a click on a row showed the board's floating popover. A table reads better when the row opens in
place: nothing covers the rows around it, and nothing floats or flips. The board keeps its popover.

**Approaches.** (1) The popover, as on the board: floats, covers rows. (2) A details band under the clicked row, in
the table's own flow (picked). (3) A side panel: takes width the table needs.

**What it does.**
- A click on a row (or Enter on its title) opens its details under it; a click on it again, or Esc, closes them. One
  row open at a time: a click on another row moves the details there. Esc puts focus back on the title and never
  reaches the window. Controls in the row (the sub-issue chevron) keep their own action; text being selected opens
  nothing.
- The open row and its details are one surface: a light accent tint, no line between them, one accent bar down the
  left. The open row shows its whole title (it wraps instead of the ellipsis).
- The details start under the title text, in columns, each set apart its own way:
  - **Description**, in a white box: the one filled surface. A long one stops at about 6 lines and scrolls inside, with
    the app's bottom fade, so the details never grow past that. A shimmer while it loads; "No description" when empty.
  - **Pull requests**, each an outlined chip: icon, number (opens it on GitHub, as the popover's does), state.
  - **Sub-issues** (a parent): "Sub-issues" and "2 of 14 done", then up to 4 open ones, failing first, as a plain
    ruled list. Each opens that sub-issue in the table: the parent's sub-issue rows open, and its own details open
    under it. Then "Show all N sub-issues", which opens the parent's sub-issue rows ("Hide sub-issues" once open).
  - **Details**: label and value pairs, each only when it has one: Assignees, Repo, Labels, Also in, Closed.
  - Nothing repeats a column the row already shows (status, size, priority, target date).
- A footer bar closes the block: "Updated 3 days ago" on the left; Copy link and Open on GitHub on the right.
- A column with nothing to say is left out and the others take its space.
- The details stay in view when the table scrolls sideways (they are as wide as the table's visible area).

**Not changed.** The board's popover. The table's columns, sorting and folds.
