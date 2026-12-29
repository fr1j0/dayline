import { describe, expect, it } from 'vitest'
import type { PullSignal, WorkItem } from '../domain/types'
import { raisedOn } from './raised'

const pull = (over: Partial<PullSignal> = {}): PullSignal => ({ number: 1, url: 'u', state: 'open', isDraft: false, checks: 'pass', reviewDecision: null, ...over })
const on = (...pulls: PullSignal[]) => raisedOn({ pulls } as WorkItem)

describe('raisedOn', () => {
  it('counts what does not block merging: optional checks that fail and open comments, in words too', () => {
    expect(on(pull({ optional: ['lint'], comments: 2 }))).toMatchObject({ count: 3, said: ['1 optional check failing: lint', '2 open comments'] })
    expect(on(pull({ optional: ['lint', 'size'], comments: 1 })).said).toEqual(['2 optional checks failing: lint, size', '1 open comment'])
    expect(on(pull())).toMatchObject({ count: 0, said: [], blocking: [] })
  })

  it('names what blocks apart, and leaves out drafts and finished pull requests', () => {
    expect(on(pull({ checks: 'fail', blocking: ['unit'] }))).toMatchObject({ count: 0, blocking: ['unit'] })
    expect(on(pull({ state: 'merged', comments: 4 }), pull({ isDraft: true, optional: ['lint'] })).count).toBe(0)
  })
})
