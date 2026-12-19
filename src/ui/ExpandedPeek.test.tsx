import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import type { Board, Card, Lane, ProjectValues, RowKind, WorkItem } from '../domain/types'
import { ExpandedPeek, findPeekSource } from './ExpandedPeek'

// Invented items.
const values = (): ProjectValues => ({
  projectId: 'P1', updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
  targetDate: null, priority: null,
})
function item(number: number, title: string, over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: `I_${number}`, kind: 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/issues/${number}`, state: 'open', closedReason: null, closedAt: null,
    updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [values()],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [], ...over,
  }
}
const card = (it: WorkItem, row: RowKind, lane: Lane, over: Partial<Card> = {}): Card => ({
  key: it.id, item: it, row, lane, isBug: false, project: { id: 'P1', title: 'Acme App', colorIndex: 0 },
  alsoIn: 0, signal: null, parent: null, ...over,
})
const kid = item(9, 'A sub-issue')
const parent = card(item(1, 'Export button stays disabled'), 'work', 'progress', {
  parent: { done: 0, progress: 1, next: 0, total: 1, children: [{ item: kid, lane: 'progress' }] } as unknown as Card['parent'],
})
const other = card(item(2, 'Release notes draft'), 'work', 'next')
const board: Board = {
  mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
  cells: { bugs: { next: [], progress: [], done: [] }, work: { next: [other], progress: [parent], done: [] }, reviews: { next: [], progress: [], done: [] } },
  needsYou: 0, generatedAt: '2026-12-16T09:30:00Z',
}

function Harness({ onOpen = () => {} }: { onOpen?: (url: string) => void }) {
  const area = useRef<HTMLDivElement>(null)
  return (
    <div className="content" ref={area}>
      {[parent, other].map((c) => (
        <article key={c.key} data-peek={c.item.id}>
          <button type="button" data-card="">#{c.item.number} {c.item.title}</button>
          <span>Acme App</span>
          <button type="button" aria-label="Open on GitHub" onClick={() => onOpen(c.item.url)}>gh</button>
        </article>
      ))}
      <table><tbody><tr data-peek={kid.id}><td><button type="button" data-card="">#9 A sub-issue</button></td></tr></tbody></table>
      <ExpandedPeek area={area} board={board} projects={[]} onOpen={onOpen} />
    </div>
  )
}
const title = (name: string) => screen.getByRole('button', { name })
const dialog = () => screen.queryByRole('dialog')

describe('ExpandedPeek', () => {
  it('opens the detail popover on a click anywhere on a card, and switches on another card', () => {
    render(<Harness />)
    fireEvent.click(screen.getAllByText('Acme App')[0])
    expect(dialog()).toHaveAccessibleName('#1 Export button stays disabled')
    fireEvent.click(title('#2 Release notes draft'))
    expect(dialog()).toHaveAccessibleName('#2 Release notes draft')
  })

  it('takes focus on the popover itself, not its Open on GitHub button, so a click draws no focus ring on that button', () => {
    render(<Harness />)
    fireEvent.click(title('#2 Release notes draft'))
    const box = dialog()!
    expect(document.activeElement).toBe(box)
    expect(box).toHaveAttribute('tabindex', '-1')
    // Esc still closes it from there.
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(dialog()).toBeNull()
  })

  it('closes when the same card is clicked again', () => {
    render(<Harness />)
    fireEvent.click(title('#2 Release notes draft'))
    fireEvent.click(title('#2 Release notes draft'))
    expect(dialog()).toBeNull()
  })

  it('leaves the card\'s own controls alone: its GitHub button opens GitHub, no popover', () => {
    const onOpen = vi.fn()
    render(<Harness onOpen={onOpen} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Open on GitHub' })[0])
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/1')
    expect(dialog()).toBeNull()
  })

  it('opens a sub-issue\'s row too, which has no card of its own', () => {
    render(<Harness />)
    fireEvent.click(title('#9 A sub-issue'))
    expect(dialog()).toHaveAccessibleName('#9 A sub-issue')
  })

  it('closes on Esc, keeps that Esc from the window, and puts focus back on the card\'s title', () => {
    const outside = vi.fn()
    render(<Harness />)
    window.addEventListener('keydown', outside)
    fireEvent.click(title('#2 Release notes draft'))
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(dialog()).toBeNull()
    expect(title('#2 Release notes draft')).toHaveFocus()
    expect(outside).not.toHaveBeenCalled()
    window.removeEventListener('keydown', outside)
  })

  it('closes on a press outside the popover and the card', () => {
    render(<Harness />)
    fireEvent.click(title('#2 Release notes draft'))
    fireEvent.mouseDown(document.body)
    expect(dialog()).toBeNull()
  })

  it('follows its card on a scroll (a click on a half-hidden card scrolls its column), and closes once the card is out of view', () => {
    render(<Harness />)
    const card = title('#2 Release notes draft').closest('article')!
    const host = document.querySelector('.yd-host')!
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 500, left: 0, right: 800, width: 800, height: 500, x: 0, y: 0, toJSON() {} } as DOMRect)
    let top = 300
    vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => ({ top, bottom: top + 60, left: 20, right: 300, width: 280, height: 60, x: 20, y: top, toJSON() {} }) as DOMRect)
    fireEvent.click(title('#2 Release notes draft'))
    top = 200
    fireEvent.scroll(document.querySelector('.content')!)
    expect(dialog()).not.toBeNull()
    top = -200
    fireEvent.scroll(document.querySelector('.content')!)
    expect(dialog()).toBeNull()
  })

  it('leaves Esc to a text field while the popover is open', () => {
    render(<><input aria-label="Filter" /><Harness /></>)
    fireEvent.click(title('#2 Release notes draft'))
    const input = screen.getByRole('textbox', { name: 'Filter' })
    input.focus()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(dialog()).not.toBeNull()
  })

  it('opens nothing while text is selected', () => {
    render(<Harness />)
    const range = document.createRange()
    range.selectNodeContents(screen.getAllByText('Acme App')[0])
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    fireEvent.click(screen.getAllByText('Acme App')[0])
    expect(dialog()).toBeNull()
    window.getSelection()!.removeAllRanges()
  })
})

describe('findPeekSource', () => {
  it('finds a card by its item, and a sub-issue without a card', () => {
    expect(findPeekSource(board, 'I_2')).toEqual({ item: other.item, card: other })
    expect(findPeekSource(board, 'I_9')).toEqual({ item: kid, card: null })
    expect(findPeekSource(board, 'nope')).toBeNull()
  })
})
