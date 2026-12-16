import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { board } from '../../preview/fixtures'
import type { Board, ProjectMeta, RowKind, WorkItem } from '../../domain/types'
import { buildBoard } from '../../rules/board'
import { BoardView } from './BoardView'

const LANES = ['next', 'progress', 'done'] as const
const NAMES = ['Next', 'In progress', 'Done this week']
const items = (n: number) => (n === 0 ? 'None' : `${n} ${n === 1 ? 'item' : 'items'}`)

/** The board with the row fold state kept, as the app keeps it in settings. */
function Folding({ b = board }: { b?: Board }) {
  const [rows, setRows] = useState<RowKind[]>([])
  return <BoardView board={b} onOpen={() => {}} collapsedRows={rows} onCollapsedRowsChange={setRows} />
}

const rowButton = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })

describe('BoardView swimlanes', () => {
  it('folds a row from its label, and unfolds it again', () => {
    const onChange = vi.fn()
    const { rerender } = render(<BoardView board={board} onOpen={() => {}} collapsedRows={[]} onCollapsedRowsChange={onChange} />)
    const bugs = rowButton('Bugs')
    expect(bugs).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(bugs)
    expect(onChange).toHaveBeenLastCalledWith(['bugs'])

    rerender(<BoardView board={board} onOpen={() => {}} collapsedRows={['bugs']} onCollapsedRowsChange={onChange} />)
    expect(rowButton('Bugs')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: 'Bugs, Next' })).toBeNull()
    fireEvent.click(rowButton('Bugs'))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('shows a folded row as one line with its count per column', () => {
    const rows: RowKind[] = ['work']
    const { container } = render(<BoardView board={board} onOpen={() => {}} collapsedRows={rows} onCollapsedRowsChange={() => {}} />)
    const line = container.querySelector('.fold-line')!
    expect(line).not.toBeNull()
    const cells = within(line as HTMLElement).getAllByRole('listitem')
    // Each count carries its column's name for screen readers, hidden on screen.
    expect(cells.map((c) => c.textContent)).toEqual(
      LANES.map((l, i) => `${NAMES[i]}: ${items(board.cells.work[l].length)}`))
    expect(cells.map((c) => c.querySelector('.vh')?.textContent)).toEqual(NAMES.map((n) => `${n}: `))
    // The other rows still show their cards.
    expect(screen.getByRole('region', { name: 'Bugs, Next' })).toBeInTheDocument()
  })

  it('moves focus to the row button when folding a row that holds the focused card', () => {
    render(<Folding />)
    const bugCard = within(screen.getByRole('region', { name: 'Bugs, Next' })).getAllByRole('button')[0]
    bugCard.focus()
    fireEvent.click(rowButton('Bugs'))
    expect(rowButton('Bugs')).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(rowButton('Bugs'))
  })

  it('leaves focus alone when folding a row that does not hold it', () => {
    render(<Folding />)
    const workCard = within(screen.getByRole('region', { name: 'Features and tasks, Next' })).getAllByRole('button')[0]
    workCard.focus()
    fireEvent.click(rowButton('Bugs'))
    expect(document.activeElement).toBe(workCard)
  })

  it('counts a folded row under the project filter by the filtered project only', () => {
    const today = new Date(2026, 11, 16, 10, 0)
    const meta = (id: string, title: string): ProjectMeta => ({
      id, number: 1, title, owner: 'acme', url: 'u', colorIndex: 0, statusFields: [], iteration: null, size: null,
      estimateFieldName: null, targetDateFieldName: null, priority: null,
    })
    const issue = (n: number, projectId: string, option: string): WorkItem => ({
      id: `I_${n}`, kind: 'issue', number: n, repo: 'acme/app', title: `Task ${n}`, url: `u${n}`, state: 'open',
      closedReason: null, closedAt: null, updatedAt: '2026-12-15T00:00:00Z', issueType: null, labels: [],
      reasons: ['assigned'], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
      projectValues: [{
        projectId, updatedAt: '2026-12-15T00:00:00Z', status: { fieldName: 'Status', option }, iterationId: null,
        size: null, estimate: null, targetDate: null, priority: null,
      }],
    })
    const input = {
      items: [issue(1, 'p1', 'Todo'), issue(2, 'p1', 'Todo'), issue(3, 'p2', 'Todo'), issue(4, 'p2', 'In progress')],
      reviews: [], projects: [meta('p1', 'Web'), meta('p2', 'Mobile')], mappings: {}, doneWindowDays: 7, today,
    }
    const counts = (filterProjectId: string | null) => {
      const { container, unmount } = render(
        <BoardView
          board={buildBoard({ ...input, filterProjectId })} onOpen={() => {}} collapsedRows={['work']}
          onCollapsedRowsChange={() => {}}
        />,
      )
      const line = container.querySelector('.fold-line.work') as HTMLElement
      const text = within(line).getAllByRole('listitem').map((c) => c.textContent)
      const label = rowButton('Features and tasks').textContent
      unmount()
      return { text, label }
    }
    expect(counts(null)).toEqual({ text: ['Next: 3 items', 'In progress: 1 item', 'Done this week: None'], label: 'Features and tasks4' })
    expect(counts('p1')).toEqual({ text: ['Next: 2 items', 'In progress: None', 'Done this week: None'], label: 'Features and tasks2' })
    expect(counts('p2')).toEqual({ text: ['Next: 1 item', 'In progress: 1 item', 'Done this week: None'], label: 'Features and tasks2' })
  })

  it('tints each column through every row, naming it in the lane colour with a muted count', () => {
    const { container } = render(<BoardView board={board} onOpen={() => {}} />)
    const cols = [...container.querySelectorAll('.lane-col')]
    expect(cols.map((c) => c.className)).toEqual(['lane-col next', 'lane-col doing', 'lane-col done'])
    // One surface per column, from the header row to the last row.
    for (const col of cols) expect((col as HTMLElement).style.gridRow).toBe('1 / -1')
    const heads = [...container.querySelectorAll('.ch')]
    expect(heads.map((h) => h.querySelector('.cn')!.textContent)).toEqual(NAMES)
    const total = (l: typeof LANES[number]) => board.cells.bugs[l].length + board.cells.work[l].length + board.cells.reviews[l].length
    expect(heads.map((h) => h.querySelector('.cc')!.textContent)).toEqual(LANES.map((l) => items(total(l))))
  })

  it('gives every card a pill named for its lane when it has no project status', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const review = screen.getByRole('region', { name: 'Your reviews, Next' })
    expect(review.querySelector('.spill')).toHaveTextContent('Next')
    const reviewed = screen.getByRole('region', { name: 'Your reviews, Done this week' })
    expect(reviewed.querySelector('.spill')).toHaveTextContent('Done this week')
  })

  it('ends with a status legend of square marks', () => {
    render(<BoardView board={board} onOpen={() => {}} />)
    const legend = screen.getByRole('list', { name: 'Status legend' })
    const entries = within(legend).getAllByRole('listitem')
    expect(entries.map((e) => e.textContent)).toEqual([...NAMES, 'Bugs', 'Features and tasks'])
    expect(entries.map((e) => e.querySelector('.lg-mark')?.className)).toEqual([
      'lg-mark next', 'lg-mark doing', 'lg-mark done', 'lg-mark bugs', 'lg-mark work',
    ])
  })

  it('skips the cards of a folded row with J and K', () => {
    render(<BoardView board={board} onOpen={() => {}} collapsedRows={['bugs']} onCollapsedRowsChange={() => {}} />)
    fireEvent.keyDown(document.body, { key: 'j' })
    const first = board.cells.work.next[0].item
    expect(document.activeElement).toHaveTextContent(`#${first.number}`)
  })
})

describe('BoardView on a browsed day', () => {
  it("names a past day's Done column for that day", () => {
    render(<BoardView board={{ ...board, day: { date: '2026-12-15', kind: 'past' } }} onOpen={() => {}} />)
    expect(screen.getAllByText('Done on Tuesday').length).toBeGreaterThan(0)
  })

  it("keeps the Done window's name on a future day", () => {
    render(<BoardView board={{ ...board, day: { date: '2026-12-18', kind: 'future' } }} onOpen={() => {}} />)
    expect(screen.getAllByText('Done this week').length).toBeGreaterThan(0)
  })

  it('dims parent cards too', () => {
    const progress = board.cells.work.progress.map((c) => ({ ...c, dim: 'not_due' as const }))
    const b = { ...board, cells: { ...board.cells, work: { ...board.cells.work, progress } } }
    const { container } = render(<BoardView board={b} onOpen={() => {}} />)
    expect(container.querySelectorAll('article.pc.dim')).toHaveLength(1)
    expect(screen.getByRole('button', { name: /^#264 Component library: form controls, not due this day$/ })).toBeInTheDocument()
  })
})

describe('BoardView on a past day', () => {
  it("keeps that day's finishes at full strength", () => {
    const { container, rerender } = render(<BoardView board={{ ...board, day: { date: '2026-12-15', kind: 'past' } }} onOpen={() => {}} />)
    expect(container.querySelector('.grid')).toHaveClass('past-day')
    rerender(<BoardView board={board} onOpen={() => {}} />)
    expect(container.querySelector('.grid')).not.toHaveClass('past-day')
  })
})
