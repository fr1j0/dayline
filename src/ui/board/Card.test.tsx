import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { Card as CardModel, WorkItem } from '../../domain/types'
import { Card } from './Card'

function item(over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: 'I_1', kind: 'issue', number: 101, repo: 'acme/app', title: 'Retry button on the export dialog',
    url: 'https://github.com/acme/app/issues/101', state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], ...over,
  }
}

function card(over: Partial<CardModel> = {}): CardModel {
  return {
    key: 'I_1', item: item(), row: 'work', lane: 'next', isBug: false,
    project: { id: 'P1', title: 'Acme App', colorIndex: 0 }, alsoIn: 0, signal: null, parent: null, ...over,
  }
}

// Arrows, dingbats, misc symbols and emoji.
const SYMBOLS = /[\u2190-\u2BFF]|[\u{1F300}-\u{1FAFF}]/u

describe('Card', () => {
  it('renders the signal text with an icon and no symbol characters', () => {
    const { container } = render(
      <Card card={card({ signal: { kind: 'overdue', text: 'Overdue 1 day', tone: 'bad' } })} onOpen={() => {}} />,
    )
    expect(screen.getByText('Overdue 1 day')).toBeInTheDocument()
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.textContent).not.toMatch(SYMBOLS)
  })

  it('shows the number and title', () => {
    render(<Card card={card()} onOpen={() => {}} />)
    expect(screen.getByText('#101')).toBeInTheDocument()
    expect(screen.getByText('Retry button on the export dialog')).toBeInTheDocument()
  })

  it('marks a bug card and a done card', () => {
    const { container: bug } = render(<Card card={card({ isBug: true, row: 'bugs' })} onOpen={() => {}} />)
    expect(bug.firstElementChild).toHaveClass('bug')
    const { container: done } = render(<Card card={card({ lane: 'done' })} onOpen={() => {}} />)
    expect(done.firstElementChild).toHaveClass('done')
  })

  it('opens the item url from the card or its title button', () => {
    const onOpen = vi.fn()
    const { container } = render(<Card card={card()} onOpen={onOpen} />)
    fireEvent.click(container.firstElementChild!)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenLastCalledWith('https://github.com/acme/app/issues/101')
    fireEvent.click(screen.getByRole('button', { name: '#101 Retry button on the export dialog' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('names the title button from its content, with no label on the card', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} />)
    const button = screen.getByRole('button', { name: '#101 Retry button on the export dialog' })
    expect(button).toHaveAttribute('data-card')
    expect(button).not.toHaveAttribute('aria-label')
    expect(container.firstElementChild).not.toHaveAttribute('aria-label')
    expect(container.firstElementChild).not.toHaveAttribute('tabindex')
  })

  it('says "No project" without a project', () => {
    render(<Card card={card({ project: null })} onOpen={() => {}} />)
    expect(screen.getByText('No project')).toBeInTheDocument()
  })

  it('notes the other projects the item is in', () => {
    const { rerender } = render(<Card card={card({ alsoIn: 1 })} onOpen={() => {}} />)
    expect(screen.getByText('Also in 1 more project')).toBeInTheDocument()
    rerender(<Card card={card({ alsoIn: 2 })} onOpen={() => {}} />)
    expect(screen.getByText('Also in 2 more projects')).toBeInTheDocument()
  })

  it('shows who asked for a review', () => {
    render(
      <Card
        card={card({ row: 'reviews', signal: { kind: 'from', text: 'From sam-lee', tone: 'review' } })}
        onOpen={() => {}}
      />,
    )
    expect(screen.getByText('From sam-lee')).toBeInTheDocument()
  })
})
