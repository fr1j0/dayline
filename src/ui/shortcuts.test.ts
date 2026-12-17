import { describe, expect, it } from 'vitest'
import { SHORTCUTS } from './shortcuts'

// What each listed key does is tested by pressing it in the running app: App.test.tsx, "every key in the
// shortcut list", which fails for a key added here without a case there.
describe('the shortcut list', () => {
  it('is the documented set, in order', () => {
    expect(SHORTCUTS.map((s) => [s.keys.join(' '), s.what])).toEqual([
      ['⌘K /', 'Filter or jump to'], ['J K', 'Next and previous card'], ['[ ]', 'Another day, or the arrow keys'],
      ['E', 'Expand or collapse'], ['⌘1 ⌘2', 'Board or table'], ['⌘− ⌘=', 'Card size'], ['⌥1–9', 'Apply a saved view'], ['⌘R', 'Refresh'],
      ['⌘⇧S', 'Standup: your week, to read out'],
      ['Esc', 'Back to today, then close'], ['⌘Q', 'Quit Dayline'],
    ])
    expect(SHORTCUTS.filter((s) => s.short).map((s) => s.short)).toEqual(['Filter', 'Move', 'Quit'])
  })
})
