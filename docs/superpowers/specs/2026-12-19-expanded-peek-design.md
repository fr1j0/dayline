# The detail popover in the expanded view — design

## Why
In the mini view, clicking a card opens the detail popover (`CardPeek`). In the expanded view a click on a card does nothing, and a click on a table row opens GitHub, which breaks the rule that clicks stay in the app. The user wants the same popover on the board and in the table.

## Approaches
- **One delegated layer over the content area (picked).** Cards and rows carry `data-peek={item.id}`. A layer inside `.content` catches clicks and shows `CardPeek` by the clicked element. Board and table stay unaware of it, and the popover is the mini view's own, unchanged.
- An `onShow` prop threaded through BoardView, Card, ParentCard and TableView: more plumbing for the same result.
- A wider expanded-only popover: two designs to keep in step; the user asked for the same popover.

## Design
- **Opening:** a click on a card (board) or row (table), or Enter on its focused title (J/K), opens the popover by it, the way the mini view places it.
  - Clicking the open card again closes it; clicking another card switches.
  - Controls inside a card or row keep their own action: GitHub, copy, PR links, the sub-issue fold, "Show N more".
  - A click while text is selected opens nothing.
- **Closing:** Esc closes it and puts focus back on the card's title. It never reaches the window's Esc. A press outside the popover and the card closes it, and so does a scroll inside the content area.
- **What it shows:** what the mini view shows. The source is the board card with that item id, or a parent's sub-issue item, which has no card.
- **Table rows** no longer open GitHub on a click.
- **Styles:** the layer is `.yd.yd-host`, absolutely filling `.content` and see-through to the pointer. It resets the mini view's background, padding and ring, so every `.yd .ydp` rule applies as it is.
