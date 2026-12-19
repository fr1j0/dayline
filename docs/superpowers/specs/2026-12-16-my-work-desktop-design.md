# Dayline: a desktop app for your own work across GitHub Projects

Date: 2026-12-16. Status: approved by the user on 2026-12-16.

## Why

The company is moving from Jira to GitHub Projects. Finding your own work there is hard:

- Each project is its own board, so your work is spread across several.
- GitHub's global "assigned to me" list (github.com/issues) shows no project fields: no status, size or target date.
- Parent issues keep their own status, which goes stale. For example, an issue with 14 sub-issues can still say "Backlog" while 2 of them are done and 3 are in progress.

The person this is for wants one place that answers four things at a glance: what's done, what's next, what's in progress, and what's a bug. The tool must also be beautiful. Engineering tools shouldn't be a visual pain.

## Goals

1. One view of everything that's yours, across every GitHub project you have items in.
2. Clear states: Next, In progress, Done. Bugs always stand out.
3. Parent issues with sub-issues are handled well: one card per parent, never a flood of cards.
4. It works for teams with sprints and for teams without them.
5. It's polished enough that you enjoy opening it: Daylight theme with a Night shift dark mode, and real SVG icons only.

## Non-goals (for the first version)

- Editing anything. The app is read-only; clicking an item opens it on GitHub. Dragging a card to change its status comes later (see "Later").
- Replacing GitHub Projects for planning, triage or project setup.
- Team views ("everyone's work"). The app is personal.
- Jira import or any non-GitHub tracker.
- Windows or Linux builds. They aren't ruled out, just not tested or shipped in version one.

## Anti-goals (it has failed even if it works)

- It looks cheap: emoji or Unicode symbols as icons, default-looking UI, misaligned tables.
- It shows a wrong state with confidence, such as an item in "Done" that isn't done, or a bug hidden inside a parent card.
- It changes anything in the company's projects without an explicit action from the user.
- It sends GitHub data anywhere other than GitHub and the user's own machine.

## Constraints

- **Data comes only from the GitHub GraphQL API**, using the user's own token. The token needs `repo` and `read:project`.
- **Org projects have very different setups.** An example org board:
  - It has no sprint (iteration) field.
  - Status options are Backlog, Ready, In progress, In review and Done.
  - Size is XS to XL, plus a separate Estimate number.
  - Target date and Priority fields exist, alongside other custom fields.
  - Bugs have their own "Bug Status" field.
  - Other projects may use iterations and points.
- **The user is on macOS.**
- **Code signing:** the app is unsigned for personal use. Sharing it later needs an Apple Developer ID.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| Browser extension that restyles github.com | Fragile: the Projects UI is a React app with generated class names. It can't add cross-project views. | Rejected |
| Local web app (React, opened in the browser) | Fastest to build, but it's just another browser tab. No menu-bar presence or notifications. | Rejected |
| Hosted web app with "Sign in with GitHub" | Shareable by link, but needs an org-approved OAuth app, hosting and token storage before its value is proven. | Rejected for now |
| **Desktop app** | Always a keystroke away, with native notifications and the token kept in the macOS Keychain. Adds packaging and updates. | **Chosen by the user** |

## Decided with the user

- **The core screen is "My work"**: a personal board across all projects (layout X).
  - Columns: Next, In progress, Done.
  - Rows: Bugs (always on top), Features and tasks, Your reviews.
  - Mockups: `screenshots/final-light.png` and `screenshots/final-dark.png`.
- **"What counts as mine" is a setting** with four checkboxes: assigned to me, pull requests waiting for my review, created by me, mentions me. Assigned and reviews are on by default.
- **Parent issues are one card that opens up** (option B, `screenshots/sub-b-parent-card.png`).
  - The card's column comes from its sub-issues: any in progress → In progress, all done → Done, none started → Next. The parent's own status is ignored.
  - The card shows a progress bar split into done, in progress and next, plus "2 of 14 done".
  - Opened, it lists sub-issues: in progress first, then next, then done, with "Show all".
- **Sprints are optional.**
  - With an iteration field: the header shows the sprint and days left, and Done means this sprint.
  - Without one: the header shows the days of the current week, and Done means the last 7 days (adjustable).
  - "Due …" and "Overdue …" come from the target date.
  - With mixed projects under "All projects", the week mode is used.
- **There's a table view** next to the board, switched with Board / Table (`screenshots/table-light.png` and `screenshots/table-dark.png`).
  - Rows are grouped by state, with bugs pinned first in each group.
  - Parent rows expand into sub-issues.
  - Columns are sortable, and a Columns menu shows or hides them (Updated is hidden by default). It opens from a sliders icon in the command bar, just after the Board | Table switch, shown only in the table; it takes no row of its own. The menu (decided 2026-12-17, option A of three) shows "Columns" with how many show ("7 of 9 shown"), then each column by its icon and name with a switch, Title locked (always shown), then Reset to default (disabled at the default). Rows never move when switched.
- **Look:**
  - Daylight is the light theme; Night shift is the dark mode.
  - Typeface: Instrument Sans.
  - Icons: Octicons (MIT) as inline SVG. No emoji or Unicode symbols anywhere.
- **Read-only first.** Dragging to change status comes later.
- **The dropdown is a mini board** (decided 2026-12-16, replacing the earlier "Your day" panel and its brief, then the two-section list): a compact board in the menu bar, three columns side by side. It's our own design; the user asked for something creative rather than a copy of another app.
  - Clicking the menu-bar icon opens a translucent panel 540 points wide whose height fits its content exactly. A small red dot on the icon means something needs you (failing checks, a new review request, overdue).
  - **Header:** the brand on the left ("Dayline" with its mark). On the right, one expand icon ("Open the board (E)"). No "need you" count: the menu-bar icon's red dot says that, and the cards that need you lead their columns. No Refresh, no settings gear: both live in the expanded view. No greeting (it stays in the expanded header) and no pin: the collapsed dropdown always closes when you click elsewhere.
  - **Columns:** Next, In progress and Done, of equal width, each on a subtle tinted well. A heading carries the lane's mark (circle, dot, check circle), its name and its total in a neutral count pill.
    - Next and In progress start with what needs you, in this order: failing checks, reviews asked of you, overdue work, then work due today. A parent shows its failing or overdue sub-issue's signal. Your own pull requests waiting on others need you only when their checks fail. The rest follow in board order.
    - Done is this week's finished work, Monday to now, as the weekly recap counts it (issues assigned to you closed as completed, your merged pull requests), newest first.
    - Each column shows three cards at most; under them, "+N more" opens the board. A column with no cards says "Nothing here".
  - **Cards:** the type icon (bug, issue, review, open pull request; closed issue or merged pull request in Done), "#n", and on the right the signal's pill ("Failing", "Review", "2d late", "Due today"); below, the title on two lines at most. A failing card is tinted with a thin ring in the danger ink. Done's titles are quieter. Click or Enter opens the item on GitHub; hover lays a subtle wash over the card.
  - **Keyboard:** the arrow keys only. Left and Right move between columns, keeping the row (or the last card of a shorter column) and skipping a column with no cards; Up and Down move within a column. Tab walks everything in reading order. The focused card has a 2px accent ring. Focus stays on its item across a refresh.
  - **Refreshing:** data refreshes by itself: each time the dropdown opens (unless the last fetch finished under three minutes ago), every 5 minutes while the window is open and every 10 while it is hidden, and with ⌘R. While any fetch runs, a thin light streak glides along the line under the header, looping (a steady accent line under reduced motion); a refresh asked for with ⌘R ends with the line in the success ink for 2s. It never moves anything.
  - **States:** three columns of skeleton cards on a first load with no cache; the sign-in sheet when signed out; a one-line notice under the header when offline or rate-limited, with "Sign in" when the token was refused; "Nothing open. Enjoy the quiet." when nothing is open and nothing finished this week. Nothing sits below the columns.
  - **Appearance:** it follows the Mac's light or dark appearance (Daylight or Night shift) with native vibrancy. Its type is a compact scale of its own (10.5 to 12.5px).
  - **Numbers stay quiet.** The user rejected big count tiles and metric bars.
- **Menu-bar app, not an always-present app** (decided 2026-12-16): Dayline is a glance-and-act tool, not one kept open all day like a terminal or chat app.
  - No Dock icon and no separate main window. Dayline lives in the menu bar.
  - Clicking the icon, or ⌘⇧M, toggles a dropdown under the icon. Clicking outside or Esc closes it.
  - It opens on the mini board. Its expand icon, a column's "+N more" or E grows the same dropdown in place to the full board or table (about 1100×720); collapsing returns to the mini board.
  - In the expanded view, a pin keeps the dropdown open while you work elsewhere (opening an issue in the browser would otherwise close it). The mini board is never pinned.
  - Settings opens inside the expanded dropdown, from its settings menu (the gear: Settings and Quit only). Quit is ⌘Q and the settings menu.
  - **Keyboard shortcuts** (decided 2026-12-17): a key cap marked "A", the last thing in the command bar after the ⌘K cap, opens every key worth knowing (Quit included), in rows of 28px. The cap reads as "keys" where a gear or a question mark would not; it sits in the bar, beside the keys' own cap, because the header row has no room left at the smallest window.
  - Given up: full screen and ⌘Tab presence. A "Detach to window" control is a possible later addition.
- **The expanded dropdown is resizable** (decided 2026-12-16): drag any edge or corner of the expanded view to resize it, from a minimum of about 820×520 up to the screen's work area. Dayline remembers the size and reopens at it, still anchored under the menu-bar icon. The collapsed mini board keeps its fitted size.
- **Greeting: "hello" in a random language** (decided 2026-12-16, replacing "Good morning"). The header reads "<hello> <first name>", for example "Hola Alex", "こんにちは Alex", "สวัสดี Alex". The first name is the first word of the GitHub profile name, or the login when there is no name. The word comes from a fixed list of about 30 languages, with Asian ones well represented (Japanese, Korean, Mandarin, Cantonese, Thai, Vietnamese, Hindi, Bengali, Tamil, Indonesian, Malay, Filipino, Khmer, Lao, Burmese and Nepali), alongside European, African and Middle Eastern ones, each in its own script. A new one is picked each time the dropdown opens, never the same twice in a row, and it stays put while open. The tooltip (and the accessible name) gives the language and the meaning, for example "Thai: hello". Right-to-left words are isolated so the name stays in place. The words render in system fonts with the right `lang` attribute. The hello and the name are set apart: the hello is in Caveat, a handwritten script font, in the accent ink, wherever Caveat has the glyphs (Latin and Cyrillic hellos); hellos in other scripts (Japanese, Thai, Arabic and so on) stay upright in the system font for their script, in the same accent ink. The name is bold in primary text in the app's sans (decided with the user 2026-12-16, choosing Caveat from five options). The hello never changes while it shows: there is no hover reveal. Hovering it for 300ms, or tabbing to it with the keyboard, opens a dictionary-style card over the line (never a click's, a script's or the window's restored focus; the hello lets go of focus when the dropdown hides), which never moves the layout: the word and its language, the standard romanization and a simple respelling of how to say it, "interjection", and its meaning in the user's own language, the language name and their own hello ("Zulu, hello"; "Zulú, hola"). Esc closes the card first. The user's language comes from the system language, with English when unknown.
- **Fixed frame, only cards scroll** (decided 2026-12-16). In the expanded view the header (greeting, week bar, controls), the command bar with its view chips, and a footer stay fixed; nothing but the cards scrolls.
  - **Board:** each column scrolls on its own, below its fixed title, so a long Next never pushes In progress or Done out of view.
  - **Table:** the column headings stay put and the rows scroll.
  - **Collapsed mini board:** the header stays fixed and only the columns scroll.
  - **Footer** (expanded, one quiet line): on the left, the Refresh button (and the offline note when offline and no banner says it); on the right, the card size control and the app's version (`v0.1.0`, from package.json at build time). No key hints (decided 2026-12-17): the command bar shows ⌘K, and its "A" key cap lists every key. There is no update time. While any fetch runs, a thin light streak glides along its top line, as under the mini board's header.
  - Scroll bars stay hidden, with the edge fade on each scrolling area.
- **Card size: Small, Medium, Large** (decided 2026-12-16). A size selector sets how much each card shows in the expanded view. It is a three-way segmented control (S, M, L) in the footer, with ⌘− and ⌘= to step. It is remembered between launches and stored in saved views.
  - **Small:** one line per card. Bug icon if a bug, #number, the title on one line, and on the right the single most urgent signal: overdue or due, failing checks, or waiting on you. No project name (its colour mark stays), no pills, no avatars, no sub-issue list.
  - **Medium** (the default): tighter than the 2026-12-16 card, which the user found too large. Padding 8px 10px, title 13px with up to 2 lines, one meta line (project mark and name, the one status pill when it adds information, the urgent signal, and avatars at 18px), card gap 6px, and the sub-issue list folded to a "2 of 14 done" bar unless opened.
  - **Large:** roughly the 2026-12-16 card plus more: titles up to four lines, the full meta row with labels, the sub-issue list open (up to eight), each linked pull request with its checks and review state, and "updated 3h ago".
  - **Table:** row heights follow the size: 28, 36 and 44px.
- **Folding is animated** (decided 2026-12-16). Everything that folds opens and closes with motion instead of jumping:
  - group headings;
  - the sub-issue list (Medium's progress bar opening the list, "Show all N");
  - expandable rows in the table.

  The content's height eases open or shut in about 200ms, ease-out, while it fades in or out, and the chevron rotates with it. Cards below slide rather than snap. Under reduced motion it snaps instantly.
- **Graceful throughout** (decided 2026-12-16: "make the whole app gracefully appealing"). A polish pass sets one motion language and applies it everywhere. Motion answers what the user did and shows what changed; nothing moves on its own. Reduced motion turns all of it into instant changes.
  - **Nothing moves unless the user moved it** (decided 2026-12-16, after the old greeting hover reveal pushed the name and date, and a scroll bar once pushed the content). Text that changes by itself (on hover, with a state, on a timer, or when data lands) never pushes its neighbours: it reserves the room of its widest value (`StableText`) or opens as an overlay. Only the user moves things: folding a group, choosing a card size, applying filters, scrolling or resizing the window. An announced notice banner may push the board down, never sideways. `npm run test:layout` guards the rule: it marks the elements that must hold still with `data-anchor`, drives the preview through each change in both themes, and fails when an anchor moves more than 0.5px before, during (at 50% and 100% of each animation) or after it, unless the move is one of the user's, each listed once with its reason. It compares rects only, with no screenshots.
  - **Motion tokens:** 120ms for hover and press, 200ms for fold and popover, 280ms for layout. One ease-out curve, `cubic-bezier(.2,.8,.2,1)`, and a gentle spring-like curve for the window. No bounce.
  - **Dropdown open:** it grows from the menu-bar icon (scale .97 to 1, fading in, about 180ms) and leaves faster than it arrives.
  - **Collapsed to expanded:** the content crossfades while the window resizes, so it never flashes empty.
  - **Cards:**
    - hover lifts by 1px with a soft shadow, and press settles back;
    - when filters, the project, the size or the applied view change, cards slide to their new places (FLIP); a day change shows the new day without sliding anything, leaving cards fade out and arriving cards fade in;
    - a card whose state changed since the last refresh glows briefly once.
  - **Command bar:** tokens pop in and shrink away, the suggestion list unfolds from the bar, and the active row slides between options.
  - **Week bar:** moving to another day shows it in place: the board does not slide (decided 2026-12-19: the user compared a whole-board slide, a fade and a cards-only slide, and every one read as a glitch), and the day marker glides.
  - **Refresh:** only a refresh the user asked for (the button or ⌘R) moves anything; the timer, a show or focus refresh silently. One exception: the refresh line's streak shows during any fetch, whoever started it, since it only says a fetch is running and moves nothing. The Refresh button's icon is a single clockwise arc with an arrowhead, drawn in the Octicons' manner (16 grid, 1.5 stroke, round caps); it never turns (decided 2026-12-17: the user finds spinning arrows silly). The button presses to .96; while its refresh runs the icon takes the accent ink and the footer line streaks; the label crossfades with a 4px slide (Refresh, Refreshing…, Up to date) inside a box as wide as its widest label, so nothing beside it moves; success crossfades the icon into a check in the success ink for 2s, and the line shows the success ink; a failure shakes the button once (±3px, two cycles, over the slow time). Under reduced motion only the colour changes and labels swap at once.
  - **Loading:** skeleton cards shaped like the real ones, with a slow shimmer. Empty columns get a calm one-line message and no illustration.
  - **Settings, menus and the dictionary card** open with the same popover motion. Every menu and popover opens on its trigger's start edge, flipping to the end edge or to the other side when the window has no room for it, and stays 8px inside the window (decided 2026-12-17, after the table's Columns menu ran off the window's left edge).
  - **Visual consistency:**
    - one radius scale (window 16, column 14, card 10, chip 8, control 6, key cap 5, small marks 4, pill 999);
    - one shadow scale (card, popover, window), soft and Mac-like;
    - an 8px spacing rhythm;
    - tabular numbers for counts and times;
    - focus rings consistent everywhere.
- **No swimlanes: groups inside each column** (decided 2026-12-16, replacing board rows; the user found the row labels detached from their rows and folded rows reading like content). As in the reference mockup's right-hand column, each column (Next, In progress, Done) lists its cards in groups with a small heading: Bugs, Features and tasks, Your reviews, each with its count and the same icon as before. A group folds from its heading; a folded group becomes a compact tile on the card surface, with one sheet edge peeking under it, its label in text ink (the icon keeps the meaning colour), its count in a small pill, and a second line summing up what its cards still need ("1 overdue, Due Friday"), or a single line when nothing does. Empty groups are left out. Folded groups are remembered between launches (per group, across all columns). The left row-label gutter is gone, so cards get the full column width.
- **Weekdays are browsable** (decided 2026-12-16): clicking a day in the expanded week bar shows that day, with a "Showing Tuesday · Back to today" bar; Esc returns to today. A past day shows what you finished that day (closed, merged, reviews submitted); in-progress work shows as it is now, because GitHub keeps no per-day status history. **Only Done travels** (decided 2026-12-19, over a day summary, dimmed columns and slim rails, compared as mockups): Next and In progress stay at full strength with a quiet "Now" tag at their heading's end (board and table), and Done, outlined in its ink, is headed "Done on Tue 15 Dec", the date and not only the weekday, since two Tuesdays 30 days apart would read alike. Done holds only what finished on that local day, not up to it. Every filter applies as it does today, on every column: Next and In progress are today's board, and Done reads the same filters the same way. An empty column says why (decided 2026-12-19): "Nothing finished on Tue 15 Dec" when nothing did, "3 finished on Tue 15 Dec, none match these filters" with Clear filters when the filters hide it all, and under the cards shown, "2 more hidden by filters"; on today's board the same, with "N items". Mine is the baseline for these counts, never a hider. Browsing goes back only: arrows step day by day into earlier weeks, up to 30 days, and → stops at today. Days after today stay in the bar, so the week keeps its shape, but they show disabled ("Nothing to show yet") and can't be selected: GitHub keeps no forecast beyond due dates, which the cards and the "Due this week" filter already cover. On Saturday and Sunday the bar shows the working week just ended, every day selectable and none pressed, while "Due this week" looks at the coming week. Sprint mode browses the sprint's days, by the same rules. A past day's bar is a soft accent tint, today's the solid accent, and a future day's a hollow outline, so days been and days to come read apart (decided 2026-12-17).
- **Night shift contrast** (decided 2026-12-16): primary text at least 7:1, every other text at least 4.5:1 on every surface it sits on, and cards visibly separated from lanes and background. A test checks the theme's colour pairs.
- **Quick filters** (decided 2026-12-16), next to the project filter, on board and table, combinable, remembered between launches:
  - **Mine** (decided 2026-12-17), first, on by default: my work, as the board showed it before there was a whole board (anything assigned, created or mentioned as the settings ask, my pull requests, my reviews, and a parent whose sub-issues include mine). Removing it shows the **whole board**: every item of each project my work is on, open or closed inside the done window, whoever it belongs to. Settings and saved views from before it get Mine added, so nothing they show changes.
  - Why it's mine: Assigned to me, Created by me, Review requested (from each item's reasons).
  - Needs me: failing checks, overdue, or a review waiting on you.
  - Bugs only.
  - Due this week (or this sprint).
  - Has an open pull request.
  - A text search over number and title (/ focuses it).
  - Active filters show as removable chips with a "Clear" control; counts in lane and row headers reflect the filtered set.
  - The quick filters and the project shape the expanded board and table only. The collapsed mini board and the menu-bar dot always cover every project, today, unfiltered, so they never leave work out.
- **Visual language from the user's reference mockup** (decided 2026-12-16; reference image kept untracked as `screenshots/ref-user-mockup.png`, as it shows real titles). Dayline stays menu-bar only; the expanded view takes this look, without the reference's sidebar:
  - **Tinted columns:** each lane has its own soft hue (Next blue, In progress amber, Done green), with matching status pills on cards. There is no status legend: the column titles and group headings carry the meaning. Both themes; contrast rules still apply.
  - **Greeting header:** one line: the brand, a hairline divider, the "hello" greeting (see "Greeting" above) with the date beside it, then the week bar and the window controls; more air around cards. The brand is the dropdown's own: a heavy name in Plus Jakarta Sans 800 at 14px, bundled for the name only, and a small 13px mark in accent, its strokes thickened to match the name's stems, centred on the name's capitals as a logo is (decided 2026-12-17: the user wanted a heavier name and a smaller mark, with more personality than the app's own font). Everything else on the line shares one optical centre: the x-height bands of the brand's name, the greeting and the date centre together, and the divider, the week bar and the controls centre on them.
  - **Avatars:** assignees on cards, and the requester on review cards, from GitHub avatar URLs (the CSP allows that image host).
  - **Saved views:** named views that remember project, filters and board/table, chosen from the command bar (below) and its view chips, with a default view.
  - **Command bar, no sidebar** (decided 2026-12-16 after four layout mockups, `screenshots/layout-*.png`; the user chose option 4 as "gorgeous, engineering oriented and good UX"; it replaces the sidebar decision). The expanded view's content area holds only the columns (or the table), at full width.
    - One bar at the top, "Filter or jump to…" (⌘K, or / to focus). The current options sit inside it as tokens: the view (Board or Table), the project, each active quick filter, the saved view. Each token is removable (Backspace removes the last).
    - Typing shows suggestions grouped as View, Projects, Filters, Views, and Go to (an issue by number or title, which opens it). Arrow keys move, Enter applies, Esc closes the list. One project is in scope at a time: with one chosen, every other project option says "Replaces <that project>", and its own option shows checked.
    - **Saving is one click** (user concern 2026-12-16: "hard to save/fav so I don't have to type them all again and remove the defaults"):
      - A star button at the bar's right end saves the current tokens as a view; the name is typed inline in the bar (Enter saves; a sensible name is pre-filled from the tokens, such as "Acme App, Needs me").
      - Saved views are favourites shown as one-click chips just under the bar (up to six, reorderable; more go in the Views group of the suggestions). ⌥1 to ⌥9 apply them.
      - Any saved view can be made **the default**: Dayline opens with it, so there is nothing to remove each time. The built-in default is All projects, no filters, Board. A star chip shows which one is the default.
      - When the tokens differ from the applied view, the view chip shows "edited" with Save (update) and Revert.
      - The last-used tokens are also remembered between launches unless a default view is set.
    - Board/Table stays one click away without typing: a two-part Board | Table switch in the bar, both always showing, the current one raised; ⌘1 and ⌘2 switch too.
    - The greeting, date, week bar and window controls stay above the bar.
  - Not adopted: "Add issue" (Dayline is read-only for now), and the coloured left edge on cards.
- **Cards are never highlighted with a coloured left-edge stripe or border** (decided 2026-12-16). Bugs show a red bug icon by the number and sit in the tinted Bugs row; projects use a small square colour mark.

- **Standup** (decided 2026-12-17). The user reports on their week in a weekly standup and can't remember everything they did; on any day they open Standup and read their week out, or copy it as text.
  - **Range:** from the Monday of the current week (00:00 local) up to now. On Saturday and Sunday it is the week just ended, Monday to now, as the week bar shows it. No settings.
  - **What it reads**, from GitHub only (no AI service; nothing leaves the Mac), over every project, unfiltered, as "Your day" sees it:
    - Done: issues assigned to the user that closed as completed in the range, and the user's own pull requests merged in it. A merged pull request that closed one of those issues is told through the issue.
    - Done issues follow the Mine "assigned" setting, as "Your day" does: with it off, the fetch has no closed assigned issues, so the recap names none.
    - Reviews: pull requests the user reviewed in the range, each counted once.
    - Still going: today's In progress, as it is now.
    - Waiting: the user's own open pull requests, out of draft, not yet approved or sent back, by number.
    - It reuses the past-day fetch: when the last fetch doesn't reach Monday (a Done window shorter than the week so far), opening the recap reaches back to it once, as browsing an older day does.
  - **Writing,** from templates, as a script of topics, each one spoken sentence or two with "#n" references:
    - One topic per day (see Told by day below). The script itself carries no count; each day names up to 3 items, bugs and features first, folding the rest into "and N other bugs" or "and N other things". Reverts past the 3 named are folded last: into a "reverted" clause that already ends the line ("reverted a, b, and 2 other reverts"), otherwise as a clause of their own ("and reverted 2 other changes"); one is "1 other revert" or "1 other change".
    - Titles read inside the sentence: no conventional-commit prefix, no trailing ticket id (in brackets, or bare after a dash, bar or colon) or period. The first letter is lowercased unless the first word keeps its capital: "I" and its contractions (I'm, I've); a word with a capital or a digit after its first letter (iOS, GitHub, V2); or a proper noun from a fixed list, matched on the whole first word as written: the languages Arabic, English, Spanish, French, German, Chinese, Japanese, Thai, Hindi, Urdu, Russian, Portuguese, Italian and Korean; the days Monday to Sunday; the months except May and March; and Android, Apple, Google, Microsoft, Windows, Mac, macOS, Xcode, Kotlin, Tauri, TypeScript, JavaScript, Slack and Figma. Words that double as a verb or an ordinary word (React, Swift, Rust, May, March) are not on the list. Items are referred to as "#n", never by URL.
    - Verbs: bugs "fixed", features and tasks "shipped" or "finished", pull requests "merged", then "reviewed N PRs". A revert reads "reverted", naming what it took back, unquoted. A title counts as a revert only as `revert:` or `revert(scope):` (any case), or GitHub's own `Revert "…"` (the word, then a quote); an ordinary title starting with the word ("Revert button misplaced") is not one. The wording varies by week through a choice seeded by the week's Monday, never at random, so the same data gives the same text.
    - An empty week is one topic, "This week": "Quiet week so far: nothing closed yet.", followed by whatever else there is.
    - Reviews ("Reviewed N PRs"), Still going ("Still busy with …") and Waiting on review ("… waits on a review.") name up to 3 with the rest folded. Every day also keeps all its items, the folded ones too, for Cards.
  - **UI:** "Standup" (Octicon comment-discussion) sits beside Refresh in the expanded footer, in its quiet style; ⌘⇧S opens it. It covers the whole expanded window, its corners included, and moves nothing under it. On top, the title in Plus Jakarta Sans 800, the week's dates ("Monday 14 – Wednesday 16 December"), a clock of how long the user has been speaking: 0:00 with a still grey dot until the first Play, then counting from it through any pause, its dot red and breathing unless motion is reduced (decided 2026-12-19: the user only starts talking when the script starts, and a pause for a question is still their turn), a Teleprompter | Cards switch (kept in settings, Teleprompter by default), Copy as text and Close.
    - **Told by day** (decided 2026-12-17): one topic per day that has something, Monday first, past days with nothing left out, Saturday and Sunday only when used; today last, adding what is still going and what waits on review. Each day says what closed that day (bugs first, up to three named, the rest folded, "I wrapped up N things" first when it folds) and the PRs reviewed. Each "#n" chip carries its project's colour square beside the type icon.
    - **Four bands** (decided 2026-12-17), each across the whole window with its content in one centred column (880px at most): the header (progress bar, title, clock, view switch, Copy, Close) on the panel; the summary on a tinted band; the script on the window's own background; the controls on the panel, under a bar with a segment per day (read ones full, the current one filling as it is read). A hairline separates each band from the next.
    - **The summary band** (both views): one bar splitting the week's done work by project in project colours with a legend of each project's count ("Nothing done yet this week" when empty), then the four totals (done, reviewed, in progress, waiting on review) in cells divided by hairlines that run the band's height.
    - **Teleprompter:** every day scrolling past a reading line a third of the way down, its heading ("Tuesday 15 Dec", a hairline, then the day counted by kind: "1 bug fixed, 1 PR merged, 2 PRs reviewed") pinned at the top while the day is read, the next pushing it away. Every day is set alike, in Plus Jakarta Sans 700 at 22px, so lighting one changes no line break: the day on the line takes the full ink, the accent's tint and a ring, fading in over 280ms (instant when motion is reduced); the others read muted, read ones faded. The script keeps 24px inside its edges so the lit day's ring and glow are never clipped; only its bottom edge fades.
    - **Cards:** one day at a time, large, centred while it fits and otherwise starting at its heading and scrolling (each day opens at its top), "n of N" beside its heading and every item it covers listed under it with its project's colour, Back and Next, with "Up next" and the next day.
    - **Playback:** Play (a round accent button; Space) starts it and Pause stops it, to take a question. The teleprompter rises steadily, 12px a second at 1×, about a spoken pace at its size; the cards turn when their words are read at 150 a minute (4s at least). − and + (or the − and = keys) set the speed: 0.5×, 0.75×, 1×, 1.25×, 1.5×, 2×. It stops at the end. Scrolling, a key or a click while it plays moves the place and it carries on from there.
    - Both keep the same place: ↓ or → moves on a day, ↑ or ← goes back, Home and End jump, a day is clicked. Each "#n" opens its item on GitHub. Focus stays inside; Esc or Close closes and gives the focus back to the button.
    - Copy as text writes the script, one line per topic, "Label: what to say", and shows a tick for 2s. The script is built once the week lands and kept while open, so a refresh never rewrites it.
  - The clipboard is written through the webview's own clipboard API, so no new Tauri permission is needed.

## Proposed (builder's calls, made during brainstorming; the user may override)

- **Bugs:**
  - An issue counts as a bug if its GitHub issue type is "Bug", or, when it has no type, if it has a `bug` label.
  - A bug that's a sub-issue shows as its own card in the Bugs row, and as a red bug count on its parent card.
- **Status mapping:**
  - Each project's status options are mapped to Next, In progress or Done.
  - The app guesses from the option names: done/closed/shipped → Done; progress/review/doing → In progress; everything else → Next. The user corrects it once per project in settings.
  - A project may use a different status field for bugs (like "Bug Status"), so the mapping is per field.
  - A closed issue is always Done, whatever its status says.
- **Parent placement, exact rule:** all sub-issues done → Done. Any sub-issue in progress, or some done and the rest not started → In progress (work has begun). None started and none done → Next.
- **Sub-issues outside your projects:** they count toward the parent's progress by open or closed only. Closed counts as done; open counts as next unless a linked pull request is open, which makes it in progress.
- **Closed as "not planned" or as a duplicate:** not Done. These are left out of the Done column, the counts and the parent progress, so "2 of 14 done" only counts real work.
- **Pull requests and issues:**
  - An issue and the pull request that closes it are one card. The pull request supplies the status line (checks, waiting on approval, merged).
  - Your own open pull requests with no linked issue get their own card in Features and tasks, placed by state: draft → In progress, open → In progress, merged → Done.
  - A merged pull request does not move a still-open issue to Done. The issue stays where its status puts it, with "Merged" on the status line, so a forgotten close is visible.
  - Your reviews row: review requested → Next. You reviewed, and the author has pushed since or asked again → In progress. Reviews you submitted in the Done window → Done.
  - This needs three searches: `assignee:@me` (plus the other "mine" options), `author:@me is:pr`, and `review-requested:@me` / `reviewed-by:@me`. Results are deduplicated by issue or pull request ID.
  - **The whole board** (decided 2026-12-17) is fetched only while a view leaves Mine out, and after my work, which shows first: per project, its items filtered on GitHub's side (`is:open`, and `is:closed closed:>=` the done window's start), 50 a page, with the same fields as the searches. A large project takes many pages (about 30 seconds for 470 open items, about 80 points of the 5,000-an-hour budget each refresh). A page GitHub's gateway drops (502, 504) is asked once more. The whole board is kept in memory, never in the cache, and nothing that counts my work reads it: Your day, the menu-bar dot, notifications and Standup keep to my work.
- **Items in no project:** they appear, with a "No project" tag. State comes from open/closed and any linked pull request, as for sub-issues above. "Mentions me" is off by default, so mentions can't flood Next.
- **An item in several projects:** it shows once. With one project filtered, that project's fields are used. Under "All projects", the most recently updated project item wins, and the card notes "Also in 1 more project".
- **Sizes:** cards show points when the project has a number field used as points, otherwise the T-shirt size, otherwise the estimate.
- **Order:**
  - In Next, use sprint order where there is one, then priority, then target date.
  - Overdue items are marked in red but are not moved.
- **Sub-issues you only partly own:** the parent card appears, shows your sub-issues first and greys out the rest. The progress bar covers all of them.
- **A parent card speaks for your sub-issues:** failing checks on a sub-issue of yours show as "Checks failing on #N". After that come the parent's own failing checks or overdue date, then your most overdue open sub-issue as "#N overdue 2 days". The menu-bar dot, notifications, and Needs me all count it.
- **Deeper nesting:** the card shows one level, and the side panel shows deeper levels.
- **Card status line, one line, by importance:**
  1. Failing checks
  2. Overdue
  3. Due soon (within 3 days)
  4. Waiting on approval
  5. Sub-issue progress
  6. Size
- **Desktop shape:** decided with the user, see "Menu-bar app" above.
- **Notifications** (each can be switched off):
  - checks failed on your pull request
  - a review was requested from you
  - an item became overdue
- **Refresh:** every 5 minutes, when the window gains focus, and with a manual refresh: the expanded footer's Refresh button, or ⌘R in either size. There's no webhook server, and no update time is shown.
  - A show (the window gaining focus) less than 60 seconds after the last fetch finished doesn't refresh. The timer and a manual refresh always run. A manual refresh is a full refresh: it also refetches the project field definitions, past their 30-minute cache.
  - When GitHub's rate limit is spent (a GraphQL `RATE_LIMITED` error, or a 403 or 429 with `x-ratelimit-remaining: 0`), Dayline fetches nothing until `x-ratelimit-reset`, a manual refresh included, and then retries by itself. The notice reads "GitHub rate limit reached. Retrying at 14:05.", and the refresh button says it is paused until then.
- **Sign-in:**
  - On first launch, offer to use the existing GitHub CLI login (`gh auth token`) or a pasted fine-grained token.
  - The token is stored in the macOS Keychain and never written to disk in plain text.
- **Offline:** the app shows the last data it fetched with an "Offline, showing data from 10:42" notice. It never shows an empty board as if you had no work.

## Technical shape (builder's calls)

- **Shell: Tauri 2.** It uses the system WebView, so the app is small. It has native menu-bar, notification, global-shortcut and Keychain plugins. Electron would also work but ships a whole browser.
- **UI:** React, TypeScript and Vite.
  - Plain CSS with custom properties for the two themes, as in the mockups.
  - No component library, so the look stays our own.
- **Data:**
  - One GraphQL search query for "my" items, built from the settings. Each issue returns its `projectItems` with field values, `subIssues` and `subIssuesSummary`, `issueType`, labels, and linked pull requests with their check status.
  - Review requests come from a second search (`is:pr is:open review-requested:@me`).
  - Project field definitions (status options, iteration field, size field) are fetched per project and kept in memory for 30 minutes between refreshes.
  - All of this lives in one data module, separate from the UI, so a hosted web version could reuse it.
- **Rules** (status mapping, parent placement, bug detection, sprint or week mode, card status line) are plain functions with unit tests. They decide what's true on screen, so they are tested first.
- **Settings:** stored locally as JSON in the app's data folder.

## Left to the builder

- Exact GraphQL queries and paging (the search API caps at 1,000 results; a person's open work is far below that).
- Keyboard shortcuts inside the app (J/K to move, Enter to open, / to search, P to switch project, as in the Night shift mockup).
- Window size, minimum size, and the responsive rules for narrow windows.
- Empty states and error wording, written in the app's plain voice.
- App icon. The name is Dayline (chosen by the user on 2026-12-16).

## Later (not in version one)

- "Ask it" behind ⌘K: a question builds a view made for it (`screenshots/paradigm-2-ask-*.png`). Needs an AI model, opt-in with the user's own API key.
- A written brief at the top of the dropdown ("Start with #412. It's a bug, and it was due yesterday…"), first from rules and templates, later AI-written prose with the same opt-in. Version one had one, set in Newsreader; the user replaced it with a miniature of the board (2026-12-16), now the mini board.
- A focus moment for one item with live checks, and an end-of-day wrap-up with a standup draft (`screenshots/paradigm-3-moments-*.png`).

- A saved view that shows a project as its own column, as in the reference mockup (deferred 2026-12-16).
- Drag a card to change its status, with write access. Moving back to "Next" when a project has several matching statuses needs a rule.
- A hosted version for teammates, reusing the data module.
- A side panel for the full issue view (mockup C, `screenshots/c-issue-view.png`).
- Signed builds for sharing.
- An iPhone widget, if the menu-bar panel proves useful away from the Mac.

## Mockups

All in `~/Projects/gh-projects-frontend/screenshots/`:
- `final-light.png` and `final-dark.png`: the decided board
- `panel-day-light.png` and `panel-day-dark.png`: the menu-bar quick-look panel
- `table-light.png` and `table-dark.png`: the decided table
- `sub-b-parent-card.png`: the parent card
- `style-1-daylight.png` and `style-2-night-shift.png`: the theme sources

The HTML sources are in `.superpowers/brainstorm/`.
