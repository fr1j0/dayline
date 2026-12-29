import { describe, expect, it } from 'vitest'
import type { PullSignal } from '../domain/types'
import { canAsk, reviewMessage } from './askForReview'

const pull = (over: Partial<PullSignal> = {}): PullSignal => ({
  number: 431, url: 'https://github.com/acme/app/pull/431', state: 'open', isDraft: false, checks: 'pass', reviewDecision: 'review_required',
  title: 'Turn the export button on again', author: 'jo-park', ...over,
})

describe('canAsk', () => {
  it('is for my own open pull requests that still need a review', () => {
    expect(canAsk(pull(), 'jo-park')).toBe(true)
    expect(canAsk(pull({ reviewDecision: null }), 'jo-park')).toBe(true)
    expect(canAsk(pull({ reviewDecision: 'changes_requested' }), 'jo-park')).toBe(true)
    expect(canAsk(pull({ checks: 'fail' }), 'jo-park')).toBe(true)
  })

  it("is not for a draft, an approved or finished one, or someone else's", () => {
    expect(canAsk(pull({ isDraft: true }), 'jo-park')).toBe(false)
    expect(canAsk(pull({ reviewDecision: 'approved' }), 'jo-park')).toBe(false)
    expect(canAsk(pull({ state: 'merged' }), 'jo-park')).toBe(false)
    expect(canAsk(pull({ state: 'closed' }), 'jo-park')).toBe(false)
    expect(canAsk(pull({ author: 'sam-lee' }), 'jo-park')).toBe(false)
  })

  it('is not for one whose author is unknown, even before the viewer is known', () => {
    expect(canAsk(pull({ author: undefined }), 'jo-park')).toBe(false)
    expect(canAsk(pull({ author: '' }), '')).toBe(false)
  })
})

describe('reviewMessage', () => {
  it('asks with the title as the link, then where it is and its checks', () => {
    expect(reviewMessage(pull())).toEqual({
      text: 'Review please: Turn the export button on again\nhttps://github.com/acme/app/pull/431\nacme/app #431 · checks passing',
      html: '<b>Review please:</b> <a href="https://github.com/acme/app/pull/431">Turn the export button on again</a><br><code>acme/app #431</code> · checks passing',
    })
  })

  it('asks for another look once changes were requested', () => {
    const m = reviewMessage(pull({ reviewDecision: 'changes_requested' }))
    expect(m.text).toMatch(/^Ready for another look: Turn/)
    expect(m.html).toMatch(/^<b>Ready for another look:<\/b> <a /)
  })

  it('says how the checks stand, and nothing when there are none', () => {
    const last = (checks: PullSignal['checks']) => reviewMessage(pull({ checks })).text.split('\n')[2]
    expect(reviewMessage(pull({ checks: 'pass', optional: ['lint'] })).text).toMatch(/ · checks passing, 1 optional failing$/)
    expect(last('pending')).toBe('acme/app #431 · checks running')
    expect(last('fail')).toBe('acme/app #431 · checks failing')
    expect(last('none')).toBe('acme/app #431')
  })

  it('keeps a title from being read as HTML', () => {
    const m = reviewMessage(pull({ title: 'Use <Select> & "Combobox"' }))
    expect(m.html).toContain('>Use &lt;Select&gt; &amp; &quot;Combobox&quot;</a>')
    expect(m.text).toContain('Use <Select> & "Combobox"')
  })
})
