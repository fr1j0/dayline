import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { board } from '../../preview/fixtures'
import type { RowKind } from '../../domain/types'
import { BoardView } from './BoardView'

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
    const counts = within(line as HTMLElement).getAllByRole('listitem').map((c) => c.textContent)
    const expected = (['next', 'progress', 'done'] as const).map((l) => board.cells.work[l].length)
    expect(counts).toEqual(expected.map((n) => (n === 0 ? 'None' : `${n} ${n === 1 ? 'item' : 'items'}`)))
    // The other rows still show their cards.
    expect(screen.getByRole('region', { name: 'Bugs, Next' })).toBeInTheDocument()
  })

  it('skips the cards of a folded row with J and K', () => {
    render(<BoardView board={board} onOpen={() => {}} collapsedRows={['bugs']} onCollapsedRowsChange={() => {}} />)
    fireEvent.keyDown(document.body, { key: 'j' })
    const first = board.cells.work.next[0].item
    expect(document.activeElement).toHaveTextContent(`#${first.number}`)
  })
})
