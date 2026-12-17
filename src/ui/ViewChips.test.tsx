import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { SavedView, ViewTokens } from '../rules/filters'
import { ViewChips, type ViewChipsProps } from './ViewChips'

// Invented views.
const v = (id: string, over: Partial<SavedView> = {}): SavedView => ({ id, name: `View ${id}`, view: 'board', project: null, filters: [], ...over })
const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => v(id))
const base: ViewTokens = { view: 'board', project: null, filters: [] }

function setup(over: Partial<ViewChipsProps> = {}) {
  const handlers = {
    onApply: vi.fn(), onUpdate: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), onMakeDefault: vi.fn(), onMove: vi.fn(),
    onMoveTo: vi.fn(),
  }
  render(<ViewChips views={seven} tokens={base} appliedViewId={null} defaultViewId={null} {...handlers} {...over} />)
  return handlers
}
const list = () => screen.getByRole('list', { name: 'Saved views' })
const chip = (name: RegExp | string) => within(list()).getByRole('button', { name })

describe('ViewChips', () => {
  it('shows at most six chips, in order', () => {
    setup()
    expect(within(list()).getAllByRole('listitem')).toHaveLength(6)
    expect(within(list()).queryByText('View g')).toBeNull()
  })

  it('applies a view in one click, and with ⌥1 to ⌥9, beyond the chips too', () => {
    const h = setup()
    fireEvent.click(chip(/^View b/))
    expect(h.onApply).toHaveBeenCalledWith('b')
    fireEvent.keyDown(document.body, { key: '¡', code: 'Digit1', altKey: true })
    expect(h.onApply).toHaveBeenLastCalledWith('a')
    fireEvent.keyDown(document.body, { key: '¶', code: 'Digit7', altKey: true })
    expect(h.onApply).toHaveBeenLastCalledWith('g')
    h.onApply.mockClear()
    fireEvent.keyDown(document.body, { key: 'ª', code: 'Digit9', altKey: true })
    expect(h.onApply).not.toHaveBeenCalled()
  })

  it('marks the applied view pressed and the default view with a star', () => {
    setup({ appliedViewId: 'b', defaultViewId: 'c' })
    expect(chip(/^View b/)).toHaveAttribute('aria-pressed', 'true')
    expect(chip(/^View a/)).toHaveAttribute('aria-pressed', 'false')
    expect(chip('View c, default')).toBeInTheDocument()
    expect(chip('View c, default').querySelector('svg')).not.toBeNull()
  })

  it('shows "edited" with Save and Revert when the tokens differ from the applied view', () => {
    const h = setup({ appliedViewId: 'b', tokens: { ...base, filters: ['bugs'] } })
    const item = chip(/^View b/).closest('li')!
    expect(item).toHaveTextContent('edited')
    fireEvent.click(within(item).getByRole('button', { name: 'Save changes to View b' }))
    expect(h.onUpdate).toHaveBeenCalledWith('b')
    fireEvent.click(within(item).getByRole('button', { name: 'Revert View b' }))
    expect(h.onApply).toHaveBeenCalledWith('b')
  })

  it('is not edited while the tokens match', () => {
    setup({ appliedViewId: 'b' })
    expect(chip(/^View b/).closest('li')).not.toHaveTextContent('edited')
  })

  it('moves a focused chip with ⌥← and ⌥→', () => {
    const h = setup()
    fireEvent.keyDown(chip(/^View b/), { key: 'ArrowLeft', altKey: true })
    expect(h.onMove).toHaveBeenCalledWith('b', -1)
    fireEvent.keyDown(chip(/^View b/), { key: 'ArrowRight', altKey: true })
    expect(h.onMove).toHaveBeenLastCalledWith('b', 1)
  })

  it('reorders by drag and drop', () => {
    const h = setup()
    const data = new Map<string, string>()
    const dataTransfer = { setData: (k: string, val: string) => data.set(k, val), getData: (k: string) => data.get(k) ?? '', effectAllowed: '', dropEffect: '' }
    fireEvent.dragStart(chip(/^View a/).closest('li')!, { dataTransfer })
    fireEvent.dragOver(chip(/^View d/).closest('li')!, { dataTransfer })
    fireEvent.drop(chip(/^View d/).closest('li')!, { dataTransfer })
    expect(h.onMoveTo).toHaveBeenCalledWith('a', 3)
  })

  it('offers Make default, Rename, Move left and right, and Delete from the … button and a right-click', () => {
    const h = setup()
    fireEvent.click(screen.getByRole('button', { name: 'More for View b' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.querySelector('.grow')?.textContent))
      .toEqual(['Make default', 'Rename', 'Move left', 'Move right', 'Delete'])
    expect(document.activeElement).toBe(within(menu).getAllByRole('menuitem')[0])
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Make default' }))
    expect(h.onMakeDefault).toHaveBeenCalledWith('b')
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.contextMenu(chip(/^View c/))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Delete' }))
    expect(h.onDelete).toHaveBeenCalledWith('c')
    fireEvent.contextMenu(chip(/^View c/))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Move right' }))
    expect(h.onMove).toHaveBeenCalledWith('c', 1)
  })

  it('disables Move right on the last chip, even with more views beyond the chips', () => {
    const h = setup()
    fireEvent.click(screen.getByRole('button', { name: 'More for View f' }))
    expect(screen.getByRole('menuitem', { name: 'Move right' })).toBeDisabled()
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0], { key: 'Escape' })
    fireEvent.keyDown(chip(/^View f/), { key: 'ArrowRight', altKey: true })
    expect(h.onMove).not.toHaveBeenCalled()
  })

  it('keeps focus where it is in an open menu when the chips re-render', () => {
    const handlers = {
      onApply: vi.fn(), onUpdate: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), onMakeDefault: vi.fn(), onMove: vi.fn(),
      onMoveTo: vi.fn(),
    }
    const { rerender } = render(<ViewChips views={seven} tokens={base} appliedViewId={null} defaultViewId={null} {...handlers} />)
    fireEvent.click(screen.getByRole('button', { name: 'More for View b' }))
    const del = screen.getByRole('menuitem', { name: 'Delete' })
    del.focus()
    rerender(<ViewChips views={seven} tokens={{ ...base, view: 'table' }} appliedViewId={null} defaultViewId={null} {...handlers} />)
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus()
  })

  it('leaves ⌥1 to ⌥9 alone while typing in a text field', () => {
    const h = setup()
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: '¡', code: 'Digit1', altKey: true })
    expect(h.onApply).not.toHaveBeenCalled()
    input.remove()
  })

  it('offers to remove the default from the default view', () => {
    const h = setup({ defaultViewId: 'a' })
    fireEvent.click(screen.getByRole('button', { name: 'More for View a' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove default' }))
    expect(h.onMakeDefault).toHaveBeenCalledWith(null)
  })

  it('moves through the menu with the arrows and closes it with Esc, back on the … button', () => {
    setup()
    const more = screen.getByRole('button', { name: 'More for View a' })
    fireEvent.click(more)
    const items = screen.getAllByRole('menuitem')
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(more)
  })

  it('renames inline: Enter saves, Esc cancels', () => {
    const h = setup()
    fireEvent.contextMenu(chip(/^View a/))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const field = screen.getByRole('textbox', { name: 'Rename View a' })
    expect(field).toHaveValue('View a')
    fireEvent.change(field, { target: { value: 'Morning' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(h.onRename).toHaveBeenCalledWith('a', 'Morning')
    fireEvent.contextMenu(chip(/^View a/))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Rename View a' }), { key: 'Escape' })
    expect(h.onRename).toHaveBeenCalledTimes(1)
    expect(chip(/^View a/)).toBeInTheDocument()
  })

  it('lives inside the command bar area, so J, K and the arrows leave it alone', () => {
    setup()
    expect(list().closest('[data-cmdbar]')).not.toBeNull()
  })

  it('shows nothing without saved views', () => {
    render(<ViewChips views={[]} tokens={base} appliedViewId={null} defaultViewId={null} onApply={vi.fn()} onUpdate={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onMakeDefault={vi.fn()} onMove={vi.fn()} onMoveTo={vi.fn()} />)
    expect(screen.queryByRole('list')).toBeNull()
  })
})
