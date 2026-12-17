/**
 * The keys worth knowing, in one list: the settings menu shows those marked `menu`, the footer the ones with a
 * `short` label. Each names the component whose handler answers it, so the list and the keys stay together.
 */
export interface Shortcut {
  keys: string[]
  /** What it does, as the settings menu says it. */
  what: string
  /** The footer's one-word hint, for the few it shows. */
  short?: string
  /** Shown in the settings menu (Quit has its own menu item there). */
  menu: boolean
  /** Where the handler lives. */
  handledIn: 'CommandBar' | 'BoardView' | 'App' | 'Footer' | 'ViewChips' | 'Standup'
}

export const SHORTCUTS: Shortcut[] = [
  { keys: ['⌘K', '/'], what: 'Filter or jump to', short: 'Filter', menu: true, handledIn: 'CommandBar' },
  { keys: ['J', 'K'], what: 'Next and previous card', short: 'Move', menu: true, handledIn: 'BoardView' },
  { keys: ['[', ']'], what: 'Another day, or the arrow keys', menu: true, handledIn: 'App' },
  { keys: ['E'], what: 'Expand or collapse', menu: true, handledIn: 'App' },
  { keys: ['⌘1', '⌘2'], what: 'Board or table', menu: true, handledIn: 'CommandBar' },
  { keys: ['⌘−', '⌘='], what: 'Card size', menu: true, handledIn: 'Footer' },
  { keys: ['⌥1–9'], what: 'Apply a saved view', menu: true, handledIn: 'ViewChips' },
  { keys: ['⌘R'], what: 'Refresh', menu: true, handledIn: 'App' },
  { keys: ['⌘⇧S'], what: 'Standup: your week, to read out', menu: true, handledIn: 'Standup' },
  { keys: ['Esc'], what: 'Back to today, then close', menu: true, handledIn: 'App' },
  { keys: ['⌘Q'], what: 'Quit Dayline', short: 'Quit', menu: false, handledIn: 'App' },
]
