import { describe, expect, it } from 'vitest'
import { SHORTCUTS } from './shortcuts'

// What each listed key does is tested by pressing it in the running app: App.test.tsx, "every key in the
// shortcut list", which fails for a key added here without a case there.
describe('the shortcut list', () => {
  it('is the documented set, in order', () => {
    expect(SHORTCUTS.map((s) => [s.keys.join(' '), s.what])).toEqual([
      ['⌘K /', 'Filter or jump to'], ['J K', 'Next or previous card (↑ ↓ too)'], ['[ ]', 'Previous or next day (← → too)'],
      ['E', 'Expand or collapse'], ['⌘1 ⌘2', 'Board or table'], ['⌘− ⌘=', 'Card size'], ['⌥1–9', 'Apply a saved view'], ['⌘R', 'Sync'],
      ['⌘⇧S', 'Standup: your week, to read out'],
      ['Esc', 'Close or go back, then hide'], ['⌘Q', 'Quit Dayline'], ['?', 'These shortcuts'],
    ])
  })
})
