import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import type { Card, WorkItem } from '../../domain/types'
import { CardPeek } from './CardPeek'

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
