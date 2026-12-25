import { describe, expect, it } from 'vitest'
import { isNewer, notesFrom, notesSince, offerFrom } from './updates'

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
  it('reads each bullet as its kind, a title and the detail after it, without the commit prefix', () => {
    expect(notesFrom('### Patch Changes\n\n- 34be63a: Improved: Sync is faster. It asks GitHub for less. Yours first.\n- Fixed: Two notes.')).toEqual([
      { kind: 'Improved', title: 'Sync is faster', detail: 'It asks GitHub for less. Yours first.' },
      { kind: 'Fixed', title: 'Two notes', detail: null },
    ])
  })

  it('takes the kind from the heading when a note does not say: minor is new, patch is a fix', () => {
    expect(notesFrom('### Minor Changes\n\n- A chart.\n\n### Patch Changes\n\n- A crash.').map((n) => n.kind)).toEqual(['New', 'Fixed'])
  })

  it('reads the further notes of one changeset, indented under the first', () => {
    expect(notesFrom('- 34be63a: Fixed: One.\n  - New: Two.').map((n) => [n.kind, n.title])).toEqual([['Fixed', 'One'], ['New', 'Two']])
  })

  it('does not end a title at a version, an ellipsis inside it or an abbreviation in lower case', () => {
    expect(notesFrom('- Fixed: "Syncing..." shows on macOS 13.1 too. Always.')[0]).toEqual(
      { kind: 'Fixed', title: '"Syncing..." shows on macOS 13.1 too', detail: 'Always.' })
  })

  it('joins a bullet that wraps onto indented lines, and stops at a heading or a blank line', () => {
    expect(notesFrom('- 34be63a: Sync recovers\n  by itself.\n- Next one.\n\n  Stray text.\n### Minor Changes').map((n) => n.title)).toEqual([
      'Sync recovers by itself', 'Next one',
    ])
  })

  it('has no notes for no body or a body without bullets', () => {
    expect(notesFrom(undefined)).toEqual([])
    expect(notesFrom('### Patch Changes')).toEqual([])
  })
})

describe('notesSince', () => {
  const log = '# dayline\n\n## 0.9.1\n\n- Fixed: D.\n\n## 0.9.0\n\n### Minor Changes\n\n- C.\n\n## 0.8.2\n\n- Fixed: B.\n\n## 0.8.1\n\n- Fixed: A.\n'

  it('gathers every version after the one running, up to the one offered, newest first', () => {
    expect(notesSince(log, '0.8.1', '0.9.0').map((n) => n.title)).toEqual(['C', 'B'])
    expect(notesSince(log, '0.8.1', '0.9.1').map((n) => n.title)).toEqual(['D', 'C', 'B'])
  })

  it('has none without a changelog', () => {
    expect(notesSince(undefined, '0.8.1', '0.9.0')).toEqual([])
  })
})

describe('offerFrom', () => {
  const found = (version: string) => ({ version, currentVersion: '0.8.1', body: '- a' })
  const a = { kind: 'Fixed', title: 'a', detail: null }

  it('offers what was found, and nothing when nothing was', () => {
    expect(offerFrom(null, null)).toBeNull()
    expect(offerFrom(found('0.8.2'), null)).toEqual({ version: '0.8.2', current: '0.8.1', notes: [a] })
  })

  it('tells the versions skipped too when the changelog came along, else only its own notes', () => {
    const changelog = '## 0.8.3\n\n- b\n\n## 0.8.2\n\n- a\n'
    expect(offerFrom({ ...found('0.8.3'), changelog }, null)!.notes.map((n) => n.title)).toEqual(['b', 'a'])
    expect(offerFrom({ ...found('0.8.3'), changelog: '## 0.7.0\n\n- old\n' }, null)!.notes).toEqual([a])
  })

  it('hides the dismissed version until a newer one comes out', () => {
    expect(offerFrom(found('0.8.2'), '0.8.2')).toBeNull()
    expect(offerFrom(found('0.8.3'), '0.8.2')).not.toBeNull()
    expect(offerFrom(found('0.8.2'), '0.8.3')).toBeNull()
  })
})
