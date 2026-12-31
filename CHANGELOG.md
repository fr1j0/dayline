# dayline

## 0.19.0

### Minor Changes

- 984e7df: Improved: Cards take a touch of their column's colour in the dark theme. Next, In progress and Done are easier to tell apart; the light theme keeps its white cards.

## 0.18.2

### Patch Changes

- ddb59a5: Fixed: Failing checks always have their icon. An open card left it out when it had no check to name; and checks that had just started again could still say Failing, where they now say Running.

## 0.18.1

### Patch Changes

- 4049799: Fixed: Checks that were run again count once. When a pull request's checks were cancelled and run again on the same commit, the cancelled ones still counted, so it could say Checks failing after the new run passed; only the latest run of each check counts now.
- 4049799: Fixed: Long check names no longer break an open card. Many failing optional checks squeezed the details beside them until they overlapped; more than two are now counted, with every name in the tooltip.

## 0.18.0

### Minor Changes

- 629f511: Improved: An open card is easier to match with the closed one. Failing optional checks and open comments have the same icon and amber colour in both, optional checks are named, and Needs review has the review colour.

### Patch Changes

- bac1f91: Fixed: Comments and optional checks are counted apart. A card added failing optional checks to its comment count, so it could show a comment where there was none; each now has its own icon and number. Both stay in sight when the card opens.

## 0.17.2

### Patch Changes

- e4e3f05: Improved: A repository has its own icon on cards. Cards in no project show GitHub's code icon beside the repository's name, where a grey square looked like one more project.

## 0.17.1

### Patch Changes

- cd8485d: Improved: Cards in no project show their repository. Most pull requests are in none, and "No project" said nothing about where the work is.

## 0.17.0

### Minor Changes

- 9450034: New: Clearer cards. Medium and large cards show the project and number first, then the title, then where the work stands. Open one and its description sits under the title, its status stands out, and its checks, review and open comments each have a name and a fixed place below.
- 9450034: Improved: "Checks failing" only when it blocks merging. A pull request that is approved now says so, and optional checks that fail and open comments show as a quiet count beside it. A review still to come reads "Needs review".

### Patch Changes

- 9450034: Fixed: Small cards cut their titles short. The title now uses the whole line.

## 0.16.0

### Minor Changes

- 4d8ef19: New: The whole board is there when Dayline starts. It shows as you last saw it and updates in the background, instead of loading from nothing after every restart. It stays on your Mac, and signing out deletes it.

### Patch Changes

- bd3458a: Improved: Your own work syncs faster. Dayline reads each issue and pull request once, several at a time, which also uses less of your GitHub allowance.

## 0.15.1

### Patch Changes

- 0c2a754: Improved: The whole board loads faster, by about a third on a large project, and uses less of your hourly GitHub limit.
- d052c51: Fixed: The latest work comes first. In progress is ordered by last update and Done by when it was finished; issues with sub-issues no longer sit on top. In Next, the latest update decides between cards the plan ranks the same.

## 0.15.0

### Minor Changes

- 6fd3627: New: Done starts with today. The column lists what you finished today; the rest of the week waits under it, faded, and opens day by day.
- 2fd6d0e: New: Ask for review in more places. The dropdown's preview and the table's details have it too, beside each pull request of yours that needs one.
  
  - Improved: Closed pull requests are clearer. One closed without merging says "Not merged", with its own grey icon instead of the green one for open.
- 1eaf3be: New: Choose how notifications reach you. In Settings, turn them off altogether, pick what they are for, and how often they come: every refresh, hourly or every 4 hours. They hold off while you are using Dayline, unless you say otherwise.
  
  - Improved: Quieter notifications. You get one an hour at most, and several are summed up, such as "3 things need you: 2 checks failed, 1 review requested".
  - New: Notifications open what they are about. Click one for its pull request or issue on GitHub, or for Dayline when it sums several up.
  - Improved: Fewer kinds are on to begin with. Failing checks and overdue work are off unless you turn them on. What you chose already stays.

### Patch Changes

- 2e7a8d3: Fixed: New versions show up on their own. Dayline checks every hour, and when you open it after the Mac was asleep, instead of every six hours of use.

## 0.14.1

### Patch Changes

- fe0045b: Fixed: Reopened issues no longer show as done. An issue reopened after its status was set to Done goes back to Next, or In progress with an open pull request, marked Reopened.
  
  - Fixed: Old work stays out of Done. An open issue with a Done status is dated by when it got that status, so a later edit no longer brings it back.
- 6c42f55: Fixed: Large projects load reliably. The whole board asks GitHub for fewer items at a time, and for fewer still when GitHub gives up on a request.

## 0.14.0

### Minor Changes

- ff7a5cb: New: Ask for review. An open card has it beside each pull request of yours that needs one: it copies a short message with the link, ready to paste to your team.
- d83d9ae: New: Open Dayline at login. Turn it on in Settings, under App, and Dayline is in the menu bar after every restart.
- 971bd98: New: Know when your pull request is reviewed. A notification says when it is approved or needs changes; its switch is in Settings, under Notifications.

## 0.13.2

### Patch Changes

- c0da568: Fixed: Moves to the new day after midnight. Left open overnight, Dayline stayed on yesterday until it refreshed.
- e0f9e8a: Improved: The update window is easier to read. Changes are grouped into new, improved and fixed, versions you skipped included, with a link to the release on GitHub.

## 0.13.1

### Patch Changes

- f0634c5: While Flow updates, one small ring and "Syncing..." slide in at the top, in place of a ring by every title, and drift away once the new numbers land. What a refresh changed, in Flow and on the board, now shows with one pulse before it settles, and a highlighted chart number is easier to read.

## 0.13.0

### Minor Changes

- f186677: The board and the table show what a refresh changed: new cards say New, a card that changed column fades out, fades in at its new place and says where it came from, and a changed status or signal is outlined. It all fades after a few seconds on screen.

## 0.12.0

### Minor Changes

- 2dbc086: Flow shows what it is updating and what changed. When you open it again, a small ring marks each panel still being read, and each one updates as soon as GitHub answers. What changed is highlighted for a few seconds once you can see it: a number with what it was, a new pull request, a status. Flow now also updates when its numbers are more than 5 minutes old, not 30, and with ⌘R.

## 0.11.0

### Minor Changes

- bf65bf0: While Flow loads, a small card shows how far it is and what it is reading from GitHub, instead of empty boxes.

## 0.10.6

### Patch Changes

- 1cbe6ac: On a past day in the table, Esc closes an open row before going back to today, as it does for a card on the board.

## 0.10.5

### Patch Changes

- 7a9c44e: Flow's "Review requests to you" lists only the reviews still waiting for you, and for how long. One you have reviewed, or whose pull request has merged, no longer shows; your finished reviews still count in Review time.

## 0.10.4

### Patch Changes

- ed73ee1: Flow no longer opens on an empty window when it cannot load. While GitHub is limiting Dayline, a countdown says when Flow is back; after a failed read, Try again is right there. Both sit over a faded outline of the page.
- 648b0f6: Dayline uses far less of your hourly GitHub limit, so it no longer pauses itself. Filters that only show your own work no longer download everyone's; when the whole board is shown, other people's items refresh every 15 minutes or when you press Refresh, and your own work every 5 as before.
- 2afb989: Show all, Show fewer, Clear filters and Keep Next now react like links under the pointer.
- 183cf10: An open sub-issue on a card is easier to read: it and its details share one band across the card, its whole title shows without the strike-through, and everything lines up.

## 0.10.3

### Patch Changes

- 94b1279: When Dayline doesn't know a project status, it says so: on the opened card, and beside that status in Settings, where one click keeps its guess.
- 78de079: A number lights up as a link only when you point at the number itself, not at the title beside it: in a card's sub-issues and pull requests, and in Standup's reviews.
- 06ad53e: Click a sub-issue on a card to open its details in place, as a card does. Its number opens it on GitHub.
- f06517b: Dayline keeps syncing and notifying while it is hidden on macOS 13 too.

## 0.10.2

### Patch Changes

- d660c6d: Quieter text, such as a browsed day's other work and the dates in Flow, is easier to read. Voice control can pick a day by the words on its button, and screen readers say when a description is loading.
- 1d4802e: Click an issue's or pull request's number, on a card, in the table or anywhere else, to open it on GitHub. Under the pointer it looks like the link it is. A click on the rest of a card still opens it in place.
- 576b675: The app is about 330 kB smaller: each font ships once.
- aa11a34: Updating is steadier: Install after Cancel goes on with the same download, and if Dayline can't restart itself it asks you to reopen it. What's new shows whole notes.

## 0.10.1

### Patch Changes

- 055a17c: Cancelled, Won't do, Won't fix, Abandoned and Duplicate count as done, instead of waiting in Next. A lane you chose in Settings stays as you chose it.
- 278f892: Dayline keeps syncing and notifying while it is hidden, on macOS 14 and later. macOS used to pause it until it was opened again.
- 60119c0: macOS says so when it is too old for Dayline, which needs macOS 13 or later, instead of opening it to a page that may not work.
- 2112d15: Two settings changed in quick succession are both kept. Flow no longer asks GitHub for its history while GitHub's rate limit is reached: it says when it will retry, and loads by itself then.
- efbea0f: More project statuses land in the right column without being set by hand: In development, Started, Active, Testing and QA count as in progress, and Merged, Released, Deployed and Verified as done, unless they name a stage before users, such as "Deployed to staging". A lane you chose in Settings stays as you chose it.
- d7ac3da: Syncing recovers by itself. A request GitHub never answers is given up after 30 seconds instead of holding every later sync, a passing GitHub error no longer fails the sync of your work, and after a failed sync Dayline tries again when the network comes back or you open it.
- b605413: A description that could not load says so, instead of "No description". The expanded view offers Sign in when your token cannot read projects, as the small one does.

## 0.10.0

### Minor Changes

- 310ae25: Metrics is now called Flow, and shows how your week moved: throughput, PR cycle time and review time against your usual, open work by age, how long your pull requests take to merge as a grid or a map, and what each open pull request is waiting on. Review requests include those to your teams, and can be narrowed to you or some of them. The page fits the window, and both tables sort by any column. It can count only the repositories you choose. A pull request's number opens it on GitHub.

### Patch Changes

- 7734c78: Clicking into the empty command bar lists every field you can filter by, below View, Projects, Filters and Views, each with a few of its values.

## 0.9.1

### Patch Changes

- dc5bd85: The install notes say Dayline updates itself: the quarantine command is needed once after installing, not after every update.

## 0.9.0

### Minor Changes

- debc5aa: Dayline offers new versions itself: while one is out, the version at the bottom right becomes "Update to …", which opens what's new and installs it after checking its signature, then restarts Dayline. Settings has an Updates section to check now or turn automatic checks off.

## 0.8.1

### Patch Changes

- 34be63a: macOS stops asking for the Keychain after every update. Dayline now keeps your GitHub token through Apple's own Keychain tool, the way GitHub's gh does. The first update asks one last time, naming "security"; choose Always Allow.

## 0.8.0

### Minor Changes

- 92388c0: Metrics fills the page: Kind of work splits what you finished into pull requests merged, bugs fixed and tasks closed, and You reviewed for shows whose pull requests you reviewed, with a count each. Every card snaps to the four tile columns, and the note on where the numbers come from is now the page's footer, so Retry is always in view.

## 0.7.1

### Patch Changes

- 6dce392: Every page's title has the same heading style, and the dates beside it the same size and colour.
- c6c606a: Settings, Metrics and Standup share one page header: the title 20px from the top, a back arrow before it and the Esc key last. Standup's close button becomes that back arrow, its dates sit beside the title, and its header sits on the window like the others.

## 0.7.0

### Minor Changes

- 347e651: Metrics: your week, counted. A page from the footer, next to Standup: what you finished, the reviews you gave, what is open on you and what has sat for a week. Each day reads out when you choose it, finished work splits into pull requests and issues, a table shows where it went by repository, your open pull requests split by checks and by review. It counts the way Standup does, from the week Dayline already loads.

### Patch Changes

- c5482ce: The footer reads as two groups: Sync and GitHub's messages on the left, Standup then the app's own controls on the right, set apart by thin dividers. Every control is one height, the version is quieter, and the offline and failed-board notes are shorter, so they fit whole even in the smallest window, with no tooltip.

## 0.6.1

### Patch Changes

- 886742c: Weekend days in the week bar no longer use a red-coral colour, which read like an error. They now use the working days' blues with a hatched bar, set a little apart.

## 0.6.0

### Minor Changes

- 4a663c3: The command bar takes GitHub Projects' filter syntax: type or paste `label:bug -status:Done sprint:@current` and each qualifier becomes a chip, matched against the board as GitHub would. Fields and values are suggested as you type, from your projects' own field names and the cards on the board, with `@me`, `@today` and `@current`. Plain words search titles from the last row of the list. A filter Dayline can't apply, such as a milestone, stays as a dashed amber chip that says why when it has focus. Saved views keep the filters.
- 1dd159d: Looking back at a past day is clearer. Only Done changes: it is outlined and headed with the date ("Done on Tue 15 Dec"), and holds what finished that day. Next and In progress show the board as it is now, no longer dimmed, with a "Now" tag on their heading, on the board and in the table. An empty column now says why: "Nothing finished on Tue 15 Dec", or "3 finished on Tue 15 Dec, none match these filters" with Clear filters. Under the cards, "2 more hidden by filters" counts what your filters leave out, on any day.

### Patch Changes

- 37c80ec: Choosing another day in the week bar no longer slides the board sideways: the day's cards show in place, and only the day marker moves.
- 6a76729: Standup's clock times your turn, not the window: it waits at 0:00, its dot grey, until you press Play, then counts from there, through a pause for a question too, its dot red. Each opening starts it again at 0:00.
- 8d44e52: A status pill has the same colour on a board card, in the table and in a card's preview: the board's column colours (Backlog and Ready in Next's blue, In progress in its amber, Done in its green), and purple for any review status such as In review. The table used to show Next statuses in grey and In progress in indigo, and cards showed In review in amber.

## 0.5.0

### Minor Changes

- 952eb1b: In the expanded view, a click on a board card opens it in place instead of a popover over the board: under its own lines it adds the start of the description, the due date, an issue's pull requests with their state, who is on it and when it changed, without repeating what the card already says. One card opens at a time; another click or Esc folds it, and an open card at the bottom of a column comes into view. The mini view keeps its popover.

## 0.4.0

### Minor Changes

- 54f471a: A past day no longer pushes the board down with a banner: it shows as the first chip in the command bar ("Tue 15 Dec"), its × back to today, with Try again in it when the day could not be loaded. In progress says "as of now" on a past day, on the board and in the table.
- eb761ba: In the expanded view, a click on a board card opens the same detail popover as the collapsed view. In the table, a click on a row opens its details right under it: the description, pull requests, sub-issues (each opens in the table) and where it lives, with Open on GitHub. Rows no longer open GitHub on a click.
- ddd1892: The gear opens Settings in one click. Quit Dayline moves to the end of Settings and to a right click on the menu-bar icon; ⌘Q still quits.
- c413f71: Refresh is GitHub's status too: while GitHub rate-limits, it shows the GitHub mark and "Rate limited until 15:02" in place of a refresh that can't run, and the banner above the board is gone. Offline and a failed board are said beside it, so nothing above the board moves for GitHub's state; only a token problem you must fix still shows at the top. Refresh has the footer's left corner to itself; Standup moves to the right, before the card size.
- b38ab74: Refresh is now Sync, and follows every fetch, not only the ones you ask for: while the line above the footer streaks, it says "Syncing…", disabled, with no icon. Only a sync you asked for ends with "Up to date". ⌘R is listed as Sync.
- 4f8e135: Keyboard shortcuts move to a question mark in the footer, after the card size, and open with the ? key. The command bar loses its "A" key cap, so the input is wider. The list is clearer ("Next or previous card (↑ ↓ too)", "Previous or next day (← → too)", "Close or go back, then hide") and lists ? itself. Settings spells Esc as everywhere else, the size buttons say ⌘− and ⌘= step the size, and controls with a key tell assistive tech about it (aria-keyshortcuts).
- 39026d8: Settings > Appearance can start the week on Sunday and show the weekend in the week bar, in coral; today always has a place in the bar, a Saturday or Sunday too. "This week", "Due this week" and Standup follow the same week. The header's theme button is gone: the theme is set in Settings.

### Patch Changes

- 046ba91: A board group heading shows its whole focus ring: the first one is no longer cut at the top of the column, and the card below no longer covers its bottom.
- 13adf14: Opening a card's detail popover no longer draws a focus ring on its Open on GitHub button.
- d760597: The window opens and closes at once, as a standard Mac menu-bar app does, instead of fading in (which flickered).
- d63398b: Focus rings are whole on the footer's S/M/L size, the Board/Table switch and the choices in Settings: a focused option is drawn above the one beside it. A focused Next, In progress or Done choice in Settings now shows its ring at all.
- 9684830: Settings no longer list a project's status fields that have no options to map.
- df7a163: Esc in Settings goes back to the board again, instead of also closing the window.
- ef371c9: Settings no longer repeats the Dayline name and icon above its title: the header is the way back, "Settings" and Esc, and the sections start higher.
- 725fb3f: A status chip keeps one colour for one value: "Backlog" is always Backlog's colour, even on an open pull request or a parent that sits in In progress. In the table, on board cards and in the detail popover, the colour follows what the status means (your mapping in Settings, else its name), not the lane the item sits in.
- c5b6ae6: Sync fits what it says: no empty room after "Sync" when you hover it, and none while it says "Syncing…". Its width eases to each new label (Sync, Syncing…, Up to date, the rate-limit message) instead of keeping the widest.
- dcb01fe: Syncs less often when nothing needs it: opening the window again within 3 minutes of the last sync shows what is there without asking GitHub, and while the window is hidden the timer syncs every 10 minutes instead of 5. Fewer requests, so the GitHub rate limit is much harder to hit.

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
