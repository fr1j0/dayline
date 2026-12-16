/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { Card as CardModel, WorkItem } from '../../domain/types'
import { Card } from './Card'

const css = readFileSync(join(__dirname, '../theme.css'), 'utf8')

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

  it('marks a done card', () => {
    const { container: done } = render(<Card card={card({ lane: 'done' })} onOpen={() => {}} />)
    expect(done.firstElementChild).toHaveClass('done')
  })

  it('shows a bug with the bug icon right before its number, not an accent class', () => {
    for (const lane of ['next', 'done'] as const) {
      const { container, unmount } = render(<Card card={card({ isBug: true, row: 'bugs', lane })} onOpen={() => {}} />)
      const title = container.querySelector('[data-card]')!
      expect(title.firstElementChild?.tagName.toLowerCase()).toBe('svg')
      expect(title.firstElementChild).toHaveClass('i-bad')
      expect(title.firstElementChild?.nextElementSibling).toHaveTextContent('#101')
      expect(container.firstElementChild).not.toHaveClass('bug')
      unmount()
    }
  })

  it('shows no bug icon on other cards', () => {
    const { container } = render(<Card card={card()} onOpen={() => {}} />)
    expect(container.querySelector('[data-card] svg')).toBeNull()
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

describe('theme.css', () => {
  it('draws no coloured left-edge stripe or border on any card or row', () => {
    expect(css).not.toMatch(/inset\s+[1-9]\d*px\s+0\s+0/)
    expect(css).not.toMatch(/border-left(-color|-width)?\s*:/)
    expect(css).not.toMatch(/inset 0 0 0 1px var\(--bad\)/)
  })

  it('draws the project mark as a square, not a bar', () => {
    const rule = /\.yd-pm\s*\{([^}]*)\}/.exec(css)![1]
    const width = /width:\s*(\d+)px/.exec(rule)?.[1]
    const height = /height:\s*(\d+)px/.exec(rule)?.[1]
    expect(width).toBeDefined()
    expect(width).toBe(height)
    expect(rule).not.toMatch(/stretch/)
  })
})
