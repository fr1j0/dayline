/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SHORTCUTS } from './shortcuts'

const source = (file: string) => readFileSync(join(__dirname, `${file}.tsx`), 'utf8')
const where: Record<string, string> = {
  CommandBar: 'CommandBar', BoardView: 'board/BoardView', App: 'App', Footer: 'Footer', ViewChips: 'ViewChips',
}
/** What the handler's source has to test for each key. */
const KEY_CHECK: Record<string, RegExp> = {
  '⌘K': /'k'/, '/': /'\/'/, J: /'j'/, K: /'k'/, '[': /'\['/, ']': /'\]'/, E: /'e'/, '⌘1': /Digit1/, '⌘2': /Digit2/,
  '⌘−': /sizeStep/, '⌘=': /sizeStep/, '⌥1–9': /Digit\(\[1-9\]\)/, Esc: /'Escape'/, '⌘Q': /'q'/,
}

describe('the shortcut list', () => {
  it('is the documented set, in order', () => {
    expect(SHORTCUTS.map((s) => [s.keys.join(' '), s.what])).toEqual([
      ['⌘K /', 'Filter or jump to'], ['J K', 'Next and previous card'], ['[ ]', 'Another day, or the arrow keys'],
      ['E', 'Expand or collapse'], ['⌘1 ⌘2', 'Board or table'], ['⌘− ⌘=', 'Card size'], ['⌥1–9', 'Apply a saved view'],
      ['Esc', 'Back to today, then close'], ['⌘Q', 'Quit Dayline'],
    ])
    expect(SHORTCUTS.filter((s) => s.short).map((s) => s.short)).toEqual(['Filter', 'Move', 'Quit'])
  })

  it.each(SHORTCUTS.flatMap((s) => s.keys.map((k) => [k, s.handledIn] as const)))('%s has a handler in %s', (key, file) => {
    const check = KEY_CHECK[key]
    expect(check, key).toBeDefined()
    // The size keys are matched in Footer.tsx through sizeStep.
    expect(source(where[file])).toMatch(check)
  })
})
