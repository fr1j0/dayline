import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ReadProgress } from '../data/reads'
import { clearReadProgress, setReadProgress, YOURS } from '../state/readProgress'
import { FlowLoading } from './FlowWaiting'

const tell = (name: string, p: Partial<ReadProgress>) => act(() => setReadProgress(name, { part: 0, waiting: [], found: 0, ...p }))
const line = () => document.querySelector('.fw-card p')!.textContent
const filled = () => Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
beforeEach(() => { act(clearReadProgress) })

describe('FlowLoading', () => {
  it('says what of yours is still on its way, the longest first, and fills with each answer', () => {
    render(<FlowLoading read={YOURS} />)
    expect(screen.getByRole('status')).toHaveTextContent('Gathering your week')
    expect([line(), filled()]).toEqual(['Reading your merged pull requests', 0])
    tell(YOURS, { part: .5, waiting: ['issues', 'reviews', 'merged'] })
    expect([line(), filled()]).toEqual(['Reading your merged pull requests', 50])
    tell(YOURS, { part: .75, waiting: ['open', 'reviews'] })
    expect([line(), filled()]).toEqual(['Reading the reviews you gave', 75])
    tell(YOURS, { part: .9, waiting: ['waiting'] })
    expect(line()).toBe('Reading what waits for your review')
  })

  it('counts the pull requests of a team as they come', () => {
    render(<FlowLoading read="acme/app" team />)
    expect(screen.getByRole('status')).toHaveTextContent('Gathering your team’s reviews')
    expect(line()).toBe('Reading 4 weeks of pull requests')
    tell('acme/app', { part: .2, found: 1 })
    expect(line()).toBe('1 pull request read so far')
    tell('acme/app', { part: .7, found: 1310 })
    expect([line(), filled()]).toEqual(['1,310 pull requests read so far', 70])
    expect(document.querySelector('.fw-page')).toHaveTextContent('Give and take')
  })

  it('waits for the board once the rest is there', () => {
    render(<FlowLoading read={YOURS} board />)
    expect([line(), filled()]).toEqual(['Reading your board', 100])
  })
})
