import { describe, expect, it } from 'vitest'
import { isNewer, notesFrom, offerFrom } from './updates'

describe('isNewer', () => {
  it('compares x.y.z by number, and an unreadable version is never newer', () => {
    expect(isNewer('0.8.2', '0.8.1')).toBe(true)
    expect(isNewer('0.10.0', '0.9.9')).toBe(true)
    expect(isNewer('0.8.1', '0.8.1')).toBe(false)
    expect(isNewer('0.8.0', '0.8.1')).toBe(false)
    expect(isNewer('x', '0.8.1')).toBe(false)
  })
})

describe('notesFrom', () => {
  it('keeps the changelog bullets, without the dash or a commit prefix', () => {
    expect(notesFrom('### Patch Changes\n\n- 34be63a: macOS stops asking.\n- Plain line.')).toEqual([
      'macOS stops asking.',
      'Plain line.',
    ])
  })

  it('joins a bullet that wraps onto indented lines, and stops at a heading or a blank line', () => {
    expect(notesFrom('- 34be63a: Sync recovers\n  by itself.\n- Next one.\n\n  Stray text.\n### Minor Changes')).toEqual([
      'Sync recovers by itself.', 'Next one.',
    ])
  })

  it('has no notes for no body or a body without bullets', () => {
    expect(notesFrom(undefined)).toEqual([])
    expect(notesFrom('### Patch Changes')).toEqual([])
  })
})

describe('offerFrom', () => {
  const found = (version: string) => ({ version, currentVersion: '0.8.1', body: '- a' })

  it('offers what was found, and nothing when nothing was', () => {
    expect(offerFrom(null, null)).toBeNull()
    expect(offerFrom(found('0.8.2'), null)).toEqual({ version: '0.8.2', current: '0.8.1', notes: ['a'] })
  })

  it('hides the dismissed version until a newer one comes out', () => {
    expect(offerFrom(found('0.8.2'), '0.8.2')).toBeNull()
    expect(offerFrom(found('0.8.3'), '0.8.2')).not.toBeNull()
    expect(offerFrom(found('0.8.2'), '0.8.3')).toBeNull()
  })
})
