import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ReadProgress } from '../data/reads'
import { setReadProgress } from '../state/readProgress'
import { FlowLoading } from './FlowWaiting'

const tell = (p: ReadProgress) => act(() => setReadProgress(p))
const line = () => document.querySelector('.fw-card p')!.textContent
const filled = () => Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
beforeEach(() => { act(() => setReadProgress(null)) })

describe('FlowLoading', () => {
  it('says what of yours is still on its way, the longest first, and fills with each answer', () => {
    render(<FlowLoading />)
    expect(screen.getByRole('status')).toHaveTextContent('Gathering your week')
    expect([line(), filled()]).toEqual(['Reading your merged pull requests', 0])
    tell({ part: .5, waiting: ['issues', 'reviews', 'merged'] })
    expect([line(), filled()]).toEqual(['Reading your merged pull requests', 50])
    tell({ part: .75, waiting: ['open', 'reviews'] })
    expect([line(), filled()]).toEqual(['Reading the reviews you gave', 75])
    tell({ part: .9, waiting: ['waiting'] })
    expect(line()).toBe('Reading what waits for your review')
  })

  it('waits for the board once the rest is there', () => {
    render(<FlowLoading board />)
    expect([line(), filled()]).toEqual(['Reading your board', 100])
  })
})
