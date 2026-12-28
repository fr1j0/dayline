import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Card, PullSignal, WorkItem } from '../../domain/types'
import { Viewer } from '../viewer'
import { CardPeek, pullState } from './CardPeek'

const item: WorkItem = {
  id: 'pr7', kind: 'pr', number: 7, repo: 'acme/app', title: 'Date picker fix', url: 'https://github.com/acme/app/pull/7',
  state: 'open', closedReason: null, closedAt: null, updatedAt: '2026-12-15T00:00:00Z',
  issueType: null, labels: [], reasons: ['created'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
  projectValues: [{
    projectId: 'p1', updatedAt: '2026-12-15T00:00:00Z', status: { fieldName: 'Status', option: 'Backlog' },
    iterationId: null, size: null, estimate: null, targetDate: null, priority: null,
  }],
}
const card: Card = {
  key: 'pr7', item, row: 'work', lane: 'progress', isBug: false, project: null, alsoIn: 0, signal: null, parent: null,
  statusLane: 'next',
}

describe('CardPeek: the status fact', () => {
  it("takes the status value's own colour, not the lane the card sits in", () => {
    const { container } = render(
      <CardPeek
        source={{ item, card }} projects={[]} now={new Date(2026, 11, 16, 10)} cardTop={0} cardBottom={40} left={0}
        onOpen={() => {}} onClose={() => {}}
      />,
    )
    const fact = [...container.querySelectorAll('.ydp-fact')].find((f) => f.textContent?.includes('Backlog'))!
    expect(fact).toHaveClass('tone-next')
    expect(fact).not.toHaveClass('tone-doing')
  })

  it('makes a review status purple, as on cards and in the table', () => {
    const inReview = { ...item, projectValues: [{ ...item.projectValues[0], status: { fieldName: 'Status', option: 'In review' } }] }
    const { container } = render(
      <CardPeek
        source={{ item: inReview, card: { ...card, item: inReview, statusLane: 'progress' } }} projects={[]}
        now={new Date(2026, 11, 16, 10)} cardTop={0} cardBottom={40} left={0} onOpen={() => {}} onClose={() => {}}
      />,
    )
    const fact = [...container.querySelectorAll('.ydp-fact')].find((f) => f.textContent?.includes('In review'))!
    expect(fact).toHaveClass('tone-review')
  })
})

const mine: PullSignal = {
  number: 431, url: 'https://github.com/acme/app/pull/431', state: 'open', isDraft: false, checks: 'pass', reviewDecision: null, title: 'Fix it', author: 'jo-park',
}
describe('CardPeek: pull requests', () => {
  const show = (it: WorkItem) => render(
    <Viewer value="jo-park">
      <CardPeek
        source={{ item: it, card: { ...card, item: it } }} projects={[]} now={new Date(2026, 11, 16, 10)} cardTop={0} cardBottom={40} left={0}
        onOpen={() => {}} onClose={() => {}}
      />
    </Viewer>,
  )
  const asks = () => screen.queryAllByRole('button', { name: /^Ask for review/ }).map((b) => b.getAttribute('aria-label'))

  it('offers to ask for a review beside each open one of mine', () => {
    show({ ...item, kind: 'issue', pulls: [mine, { ...mine, number: 432, author: 'sam-lee' }, { ...mine, number: 415, state: 'merged' }] })
    expect(asks()).toEqual(['Ask for review of #431'])
    expect(screen.getByRole('button', { name: /^Ask/ }).closest('li')).toHaveTextContent('#431')
  })
  it('offers it on the preview of a pull request of mine too', () => {
    show({ ...item, pulls: [mine] })
    expect(asks()).toEqual(['Ask for review of #431'])
  })
  it('says that one closed without merging was not merged, and does not mark it as open', () => {
    const { container } = show({ ...item, kind: 'issue', pulls: [{ ...mine, state: 'closed' }] })
    expect(pullState({ ...mine, state: 'closed' }).text).toBe('Not merged')
    expect(container.querySelector('.ydp-list li')).toHaveTextContent('#431Not merged')
    expect(container.querySelector('.ydp-list li > .ic')).toHaveClass('i-fa')
  })
})
