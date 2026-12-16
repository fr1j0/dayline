import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import type { Card as CardModel, Lane, ParentSummary, WorkItem } from '../../domain/types'
import octicons from '@primer/octicons'
import { ParentCard } from './ParentCard'

function item(n: number, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${n}`, kind: 'issue', number: n, repo: 'acme/app', title: `Component ${n}`,
    url: `https://github.com/acme/app/issues/${n}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
    parentId: 'I_1', subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}

// 2 done, 3 in progress, 9 next, listed out of order so the card has to sort them.
function summary(over: Partial<ParentSummary> = {}): ParentSummary {
  const lanes: Lane[] = ['done', 'next', 'progress', 'done', 'next', 'progress', 'next', 'progress',
    'next', 'next', 'next', 'next', 'next', 'next']
  const children = lanes.map((lane, i) => ({
    item: item(200 + i), lane, mine: i !== 4, checksFailing: false,
  }))
  return { done: 2, progress: 3, next: 9, total: 14, bugCount: 0, unfetched: 0, children, ...over }
}

function card(parent: ParentSummary): CardModel {
  return {
    key: 'I_1', item: item(1, { title: 'Component library', parentId: null, subIssuesTotal: 14 }), row: 'work',
    lane: 'progress', isBug: false, project: { id: 'P1', title: 'Design system', colorIndex: 1 }, alsoIn: 0,
    signal: null, parent,
  }
}

describe('ParentCard', () => {
  it('has the meta row of any card, its people at the end and no pill repeating the column', () => {
    const c = card(summary())
    c.item = { ...c.item, people: [{ login: 'ana-r', avatarUrl: 'data:image/svg+xml,a' }] }
    const { container } = render(<ParentCard card={c} onOpen={() => {}} />)
    expect(container.querySelector('.ft .ft-r')!.lastElementChild).toHaveClass('avs')
    expect(screen.getByRole('img', { name: 'ana-r' })).toHaveAttribute('title', 'ana-r')
    expect(container.querySelector('.spill')).toBeNull()
  })

  it('marks each sub-issue by its lane with a distinct icon, and names the bar on hover', () => {
    const { container } = render(<ParentCard card={card(summary())} onOpen={() => {}} />)
    const path = (name: string) => /d="([^"]+)"/.exec(octicons[name as keyof typeof octicons].heights[16]!.path)![1]
    const mark = (lane: string) => container.querySelector(`.kid[data-lane="${lane}"] .km path`)!.getAttribute('d')
    expect(mark('progress')).toBe(path('dot-fill'))
    expect(mark('next')).toBe(path('circle'))
    fireEvent.click(screen.getByRole('button', { name: 'Show all 14' }))
    expect(mark('done')).toBe(path('check-circle-fill'))
    expect(container.querySelector('.pb')).toHaveAttribute('title', '2 done, 3 in progress, 9 next')
  })

  it('shows the progress text and a three-part bar', () => {
    const { container } = render(<ParentCard card={card(summary())} onOpen={() => {}} />)
    expect(screen.getByText('2 of 14 done')).toBeInTheDocument()
    const segments = container.querySelectorAll('.pb > i')
    expect([...segments].map((s) => (s as HTMLElement).style.flexGrow)).toEqual(['2', '3', '9'])
  })

  it('lists the first five children, in progress first, then reveals all', () => {
    const { container } = render(<ParentCard card={card(summary())} onOpen={() => {}} />)
    let rows = container.querySelectorAll('.kid')
    expect(rows).toHaveLength(5)
    expect([...rows].slice(0, 3).map((r) => r.getAttribute('data-lane'))).toEqual(['progress', 'progress', 'progress'])
    expect(rows[3].getAttribute('data-lane')).toBe('next')
    fireEvent.click(screen.getByRole('button', { name: 'Show all 14' }))
    rows = container.querySelectorAll('.kid')
    expect(rows).toHaveLength(14)
    expect(rows[13].getAttribute('data-lane')).toBe('done')
  })

  it('greys out children that are not mine', () => {
    const { container } = render(<ParentCard card={card(summary())} onOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show all 14' }))
    const notMine = container.querySelectorAll('.kid.not-mine')
    expect(notMine).toHaveLength(1)
    expect(notMine[0]).toHaveTextContent('#204')
  })

  it('shows the bug count with a bug icon', () => {
    render(<ParentCard card={card(summary({ bugCount: 1 }))} onOpen={() => {}} />)
    const bugs = screen.getByText('1 bug').closest('.st')!
    expect(bugs.querySelector('svg')).not.toBeNull()
  })

  it('says how many sub-issues were not loaded', () => {
    render(<ParentCard card={card(summary({ unfetched: 3 }))} onOpen={() => {}} />)
    expect(screen.getByText('3 not loaded')).toBeInTheDocument()
  })

  it('marks a child with failing checks', () => {
    const s = summary()
    s.children[2] = { ...s.children[2], checksFailing: true }
    const { container } = render(<ParentCard card={card(s)} onOpen={() => {}} />)
    const row = [...container.querySelectorAll('.kid')].find((r) => r.textContent?.includes('#202'))!
    const checks = within(row as HTMLElement).getByText('Checks').closest('.st')!
    expect(checks).toHaveClass('bad')
    const d = /d="([^"]+)"/.exec(octicons['x-circle'].heights[16]!.path)![1]
    expect(checks.querySelector('svg path')!.getAttribute('d')).toBe(d)
  })

  it('opens the parent, or a child without opening the parent', () => {
    const onOpen = vi.fn()
    const { container } = render(<ParentCard card={card(summary())} onOpen={onOpen} />)
    fireEvent.click(container.querySelector('.kid')!)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenLastCalledWith('https://github.com/acme/app/issues/202')
    fireEvent.click(screen.getByRole('button', { name: '#1 Component library' }))
    expect(onOpen).toHaveBeenLastCalledWith('https://github.com/acme/app/issues/1')
  })
})
