/**
 * The keys worth knowing, in one list, which the key cap in the header opens. Each names the component whose handler answers it, so the list and the keys stay together.
 */
export interface Shortcut {
  keys: string[]
  /** What it does, as the shortcuts list says it. */
  what: string
  /** Where the handler lives. */
  handledIn: 'CommandBar' | 'BoardView' | 'App' | 'Footer' | 'Standup'
}

export const SHORTCUTS: Shortcut[] = [
  { keys: ['⌘K', '/'], what: 'Filter or jump to', handledIn: 'CommandBar' },
  { keys: ['J', 'K'], what: 'Next or previous card (↑ ↓ too)', handledIn: 'BoardView' },
  { keys: ['[', ']'], what: 'Previous or next day (← → too)', handledIn: 'App' },
  { keys: ['E'], what: 'Expand or collapse', handledIn: 'App' },
  { keys: ['⌘1', '⌘2'], what: 'Board or table', handledIn: 'CommandBar' },
  { keys: ['⌘−', '⌘='], what: 'Card size', handledIn: 'Footer' },
  { keys: ['⌥1–9'], what: 'Apply a saved view', handledIn: 'App' },
  { keys: ['⌘R'], what: 'Sync', handledIn: 'App' },
  { keys: ['⌘⇧S'], what: 'Standup: your week, to read out', handledIn: 'Standup' },
  { keys: ['Esc'], what: 'Close or go back, then hide', handledIn: 'App' },
  { keys: ['⌘Q'], what: 'Quit Dayline', handledIn: 'App' },
  { keys: ['?'], what: 'These shortcuts', handledIn: 'Footer' },
]
