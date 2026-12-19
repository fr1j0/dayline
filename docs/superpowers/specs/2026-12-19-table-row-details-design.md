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
- The open row is the block's heading: a deeper accent tint than its details, with no line between them (a line cut
  the row off from its content). It shows its whole title (it wraps instead of the ellipsis). No edge bar: the app
  draws no coloured stripes on rows.
- The details sit on a light tint with no boxes of their own, their text starting under the title text. Up to two
  columns, a thin hairline between, each with a small grey heading as the popover's:
  - **Description**. A long one stops at about 6 lines and scrolls inside, with the app's bottom fade, so the details
    never grow past that. A shimmer while it loads; "No description" when empty. Alone, it keeps a reading width.
  - **Work**: the pull requests (icon, number that opens it on GitHub, state), then for a parent its sub-issues: "2 of
    14 done", a bar, then up to 4 open ones, failing first, each "#310 TextField" as one phrase. Each opens that
    sub-issue in the table: the parent's sub-issue rows open, and its own details open under it. Then "Show all N
    sub-issues", which opens the parent's sub-issue rows ("Hide sub-issues" once open).
- One quiet line closes the details: avatars, "Updated 3 days ago", repo, labels, "Also in N other projects", how it
  closed; then Copy link and Open on GitHub as small labelled buttons on the right.
- Nothing repeats a column the row already shows (status, size, priority, target date, project).
- The details stay in view when the table scrolls sideways (they are as wide as the table's visible area and stick
  to its left edge).
- Esc belongs to whatever else is open first: a text field, the command bar, a menu, a panel, the Standup. A row that
  is no longer drawn (its group folded, a filter or refresh took it) is forgotten.

**Not changed.** The board's popover. The table's columns, sorting and folds.
