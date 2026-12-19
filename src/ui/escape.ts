import { inCommandBar, isTyping } from './CommandBar'
import { greetingCardOpen } from './Greeting'

/**
 * Whether an Esc belongs to something other than the board's details (a card's popover, a table row's details):
 * already handled, typed in a field or the command bar, or meant for an open menu, panel, the Standup or the
 * greeting card. Those listen later than the details' window capture listener, so the details must step aside.
 */
export function escBelongsElsewhere(e: KeyboardEvent): boolean {
  return e.defaultPrevented || isTyping(e.target) || inCommandBar(e.target) || greetingCardOpen()
    || document.querySelector('[aria-haspopup][aria-expanded="true"], .su') !== null
}
