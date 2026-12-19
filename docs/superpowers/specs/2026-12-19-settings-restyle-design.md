# Settings in the app's own look — design

## Why
In the installed app, Settings doesn't look like the rest of Dayline. Two section headings ("What counts as mine", "Notifications") are fieldset legends. The CSS floats them into the card, which works in Chromium (the preview) but not in WebKit (the app), so they sit on the card's border. The controls are stock macOS ones (checkboxes, select menus with steppers, a number spinner), where the rest of the app uses its own switch, segmented controls and Octicons. The fix is to restyle Settings so it matches the app. What each setting does stays the same.

## Approaches
- **Restyle in place with the app's own controls (picked).** Same single column and sections, each control swapped for its app counterpart. The user approved the mockup (scratchpad `settings/st-mock.png`).
- Two-pane settings with section navigation: more structure than seven short sections need.
- Only fix the legend bug: leaves the stock controls, which was the main complaint.

## Design (as approved in the mockup)
- **Header:** the app's brand, then a row with a 28px back icon button ("Back to board", `arrow-left`), the "Settings" title and an `esc` key cap at the end. Only the sections scroll.
- **Sections:** cards with the heading inside, the same for every section: `section` + `h2`, and `role="group"` labelled by the heading where it groups controls. No `fieldset`/`legend` anywhere.
- **On/off settings** (What counts as mine, Notifications): one row per setting, label on the left and the app's switch on the right (the `.sw` look from the Columns menu), with a 1px `--line` rule between rows. The team-reviews row is indented and disabled while reviews are off.
- **Lanes:**
  - Per project: a heading with its colour mark (`pm c{colorIndex}`).
  - When a project has more than one status field: a small field label above each field's rows ("Status", "Bug Status"), instead of repeating it on every row.
  - Each row: the status option as a neutral `.pl` pill, then a Next | In progress | Done segmented control. The chosen lane takes its lane wash and ink (`--lane-*-pill` / `--lane-*-ink`).
- **Done window:** a − [7] days + stepper. The number stays typeable, the native spinner is hidden, and the buttons are clamped to 1–30.
- **Theme:** a System | Daylight | Night shift segmented control with `device-desktop`, `sun` and `moon` icons.
- **Account:** unchanged in content; uses the app's `.bt` button.

## Left to the builder
- Segmented controls are native radio inputs inside labels: arrow keys, focus and form semantics come free. They are styled with `:has(input:checked)` and `:has(input:focus-visible)`, which WebKit supports.
- Switches are native checkboxes with `role="switch"` and `appearance: none`, drawn like `.sw`.
