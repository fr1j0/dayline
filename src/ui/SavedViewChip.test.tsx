import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedView, ViewTokens } from '../rules/filters'
import { Icon } from './Icon'
import { CLOSE_DELAY, OPEN_DELAY, SavedViewChip, type SavedViewChipProps } from './SavedViewChip'

// Invented views and projects.
const views: SavedView[] = [
  { id: 'v1', name: 'Acme App, Needs me', view: 'board', project: 'P_app', filters: ['needsMe'] },
  { id: 'v2', name: 'My reviews', view: 'table', project: null, filters: ['review'] },
  { id: 'v3', name: 'Bugs this week', view: 'board', project: null, filters: ['bugs', 'dueThisWeek'] },
]
const projects = [{ id: 'P_app', title: 'Acme App', colorIndex: 0 }]
const same: ViewTokens = { view: 'board', project: 'P_app', filters: ['needsMe'] }

function setup(over: Partial<SavedViewChipProps> = {}) {
  const h = {
    onApply: vi.fn(), onUpdate: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), onMakeDefault: vi.fn(), onMove: vi.fn(),
    onTokens: vi.fn(), onSaveAsNew: vi.fn(),
  }
  const props: SavedViewChipProps = { view: views[0], views, tokens: same, projects, defaultViewId: null, ...h, ...over }
  const r = render(<SavedViewChip {...props} />)
  return { ...h, rerender: (p: Partial<SavedViewChipProps>) => r.rerender(<SavedViewChip {...props} {...p} />) }
}
const chip = () => screen.getByRole('button', { name: 'Acme App, Needs me, saved view' })
const panel = () => screen.queryByRole('dialog')
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
/** Opens the panel by a click, unless it is open already. */
const open = (name = 'Acme App, Needs me') => {
  if (!panel()) fireEvent.click(screen.getByRole('button', { name: `${name}, saved view` }))
  return screen.getByRole('dialog')
}
const drawn = (name: 'star' | 'star-fill') => render(<Icon name={name} size={12} />).container.querySelector('svg')!.innerHTML

describe('SavedViewChip', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('shows the view as one chip: a filled star, its name and a way to take it off', () => {
    const h = setup()
    expect(chip().querySelector('svg')!.innerHTML).toBe(drawn('star-fill'))
    expect(chip().querySelector('.svc-n')).toHaveTextContent('Acme App, Needs me')
    expect(chip()).toHaveAttribute('aria-haspopup', 'dialog')
    expect(chip()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Remove view Acme App, Needs me' }))
    expect(h.onApply).toHaveBeenCalledWith(null)
  })

  it('opens on hover after 150ms, not before', () => {
    setup()
    fireEvent.mouseEnter(chip())
    wait(OPEN_DELAY - 1)
    expect(panel()).toBeNull()
    wait(1)
    expect(panel()).not.toBeNull()
    expect(chip()).toHaveAttribute('aria-expanded', 'true')
  })

  it('does not open when the pointer only crosses the chip', () => {
    setup()
    fireEvent.mouseEnter(chip())
    wait(OPEN_DELAY - 50)
    fireEvent.mouseLeave(chip())
    wait(OPEN_DELAY)
    expect(panel()).toBeNull()
  })

  it('stays open moving from the chip into the panel, and closes 200ms after leaving both', () => {
    setup()
    fireEvent.mouseEnter(chip())
    wait(OPEN_DELAY)
    fireEvent.mouseLeave(chip())
    fireEvent.mouseEnter(panel()!)
    wait(CLOSE_DELAY * 2)
    expect(panel()).not.toBeNull()
    fireEvent.mouseLeave(panel()!)
    wait(CLOSE_DELAY - 1)
    expect(panel()).not.toBeNull()
    wait(1)
    expect(panel()).toBeNull()
  })

  it('toggles on click, Enter and Space; Esc closes it and focuses the chip', () => {
    setup()
    fireEvent.click(chip())
    expect(panel()).not.toBeNull()
    fireEvent.click(chip())
    expect(panel()).toBeNull()
    fireEvent.keyDown(chip(), { key: 'Enter' })
    expect(panel()).not.toBeNull()
    fireEvent.keyDown(chip(), { key: 'Enter' })
    expect(panel()).toBeNull()
    fireEvent.keyDown(chip(), { key: ' ' })
    expect(panel()).not.toBeNull()
    fireEvent.keyDown(within(panel()!).getAllByRole('button')[0], { key: 'Escape' })
    expect(panel()).toBeNull()
    expect(chip()).toHaveFocus()
  })

  it('a click keeps the panel open when the pointer then leaves', () => {
    setup()
    fireEvent.click(chip())
    fireEvent.mouseLeave(chip())
    wait(CLOSE_DELAY * 2)
    expect(panel()).not.toBeNull()
  })

  it('lists the view\'s filters under "Filters in this view", the project with its colour mark, each removable', () => {
    const h = setup()
    const p = open()
    expect(within(p).getByText('Filters in this view')).toBeInTheDocument()
    const fs = p.querySelector('.svc-fs')!
    expect([...fs.querySelectorAll('.tok')].map((t) => t.textContent)).toEqual(['Acme App', 'Needs me'])
    expect(fs.querySelector('.tok .pm.c0')).not.toBeNull()
    fireEvent.click(within(p).getByRole('button', { name: 'Remove Needs me' }))
    expect(h.onTokens).toHaveBeenCalledWith({ ...same, filters: [] })
    fireEvent.click(within(p).getByRole('button', { name: 'Remove Acme App' }))
    expect(h.onTokens).toHaveBeenLastCalledWith({ ...same, project: null })
  })

  it('offers no Save, Save as new or Revert while the view is as saved', () => {
    setup()
    const p = open()
    expect(within(p).queryByText('Edited')).toBeNull()
    for (const name of ['Save changes', 'Save as new view', 'Revert']) expect(within(p).queryByRole('button', { name })).toBeNull()
    expect(chip().querySelector('.svc-dot')).toBeNull()
  })

  it('marks an edited view with a dot and "Edited", outlines what was added, and offers Save, Save as new and Revert', () => {
    const h = setup({ tokens: { ...same, filters: ['needsMe', 'bugs'] } })
    expect(chip().querySelector('.svc-dot')).not.toBeNull()
    const p = open()
    expect(within(p).getByText('Edited')).toBeInTheDocument()
    const added = [...p.querySelectorAll('.svc-fs .tok.added')].map((t) => t.textContent)
    expect(added).toEqual(['Bugs only'])
    fireEvent.click(within(p).getByRole('button', { name: 'Save changes' }))
    expect(h.onUpdate).toHaveBeenCalledWith('v1')
    fireEvent.click(open().querySelector('[data-act=new]')!)
    expect(h.onSaveAsNew).toHaveBeenCalled()
    fireEvent.click(within(open()).getByRole('button', { name: 'Revert' }))
    expect(h.onApply).toHaveBeenCalledWith('v1')
  })

  it('lists the other views under "Switch to" with their ⌥ keys and outline stars, the default marked; a click applies one', () => {
    const h = setup({ defaultViewId: 'v3' })
    const p = open()
    expect(within(p).getByText('Switch to')).toBeInTheDocument()
    const rows = [...p.querySelectorAll<HTMLElement>('.svc-row')]
    expect(rows.map((r) => r.querySelector('.grow')!.textContent)).toEqual(['My reviews', 'Bugs this week'])
    expect(rows.map((r) => r.querySelector('kbd')!.textContent)).toEqual(['⌥2', '⌥3'])
    expect(rows[1]).toHaveTextContent('Default')
    expect(rows[0].querySelector('svg')!.innerHTML).toBe(drawn('star'))
    fireEvent.click(within(rows[0]).getByRole('button', { name: /^My reviews/ }))
    expect(h.onApply).toHaveBeenCalledWith('v2')
    expect(panel()).toBeNull()
  })

  it('manages a view from its ··· menu: default, rename, move and delete', () => {
    const h = setup({ defaultViewId: 'v2' })
    const more = (name: string) => within(open()).getByRole('button', { name: `More for ${name}` })
    fireEvent.click(more('My reviews'))
    const menu = screen.getByRole('menu', { name: 'My reviews actions' })
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Remove default', 'Rename', 'Move up', 'Move down', 'Delete'])
    expect(within(menu).getByRole('menuitem', { name: 'Move down' })).not.toBeDisabled()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Remove default' }))
    expect(h.onMakeDefault).toHaveBeenCalledWith(null)
    fireEvent.click(more('Bugs this week'))
    expect(screen.getByRole('menuitem', { name: 'Move down' })).toBeDisabled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Make default' }))
    expect(h.onMakeDefault).toHaveBeenLastCalledWith('v3')
    fireEvent.click(more('Bugs this week'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move up' }))
    expect(h.onMove).toHaveBeenCalledWith('v3', -1)
    fireEvent.click(more('My reviews'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(h.onDelete).toHaveBeenCalledWith('v2')
  })

  it('manages the applied view itself from the ··· beside "Filters in this view"', () => {
    const h = setup()
    const p = open()
    fireEvent.click(within(p.querySelector('.svc-h')! as HTMLElement).getByRole('button', { name: 'More for Acme App, Needs me' }))
    const menu = screen.getByRole('menu', { name: 'Acme App, Needs me actions' })
    expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toBeDisabled()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete' }))
    expect(h.onDelete).toHaveBeenCalledWith('v1')
  })

  it('draws a view\'s menu over the panel, under its ··· or above it when the window ends first', () => {
    setup()
    const p = open()
    const box = (top: number, height: number) => ({ top, bottom: top + height, left: 300, right: 300 + 200, width: 200, height, x: 300, y: top, toJSON() {} }) as DOMRect
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('svc-menu')) return box(0, 200)
      if (this.classList.contains('svc-more')) return box(window.innerHeight - 44, 24)
      return box(0, 0)
    })
    fireEvent.click(within(p).getByRole('button', { name: 'More for Bugs this week' }))
    const menu = screen.getByRole('menu', { name: 'Bugs this week actions' })
    expect(menu).toHaveClass('up')
    expect(parseFloat(menu.style.top)).toBeLessThan(window.innerHeight - 44 - 200 + 1)
    rect.mockRestore()
  })

  it('keeps a hover-opened panel open when the chip is then clicked, pinned against the pointer leaving', () => {
    setup()
    fireEvent.mouseEnter(chip())
    wait(OPEN_DELAY)
    fireEvent.click(chip())
    expect(panel()).not.toBeNull()
    fireEvent.mouseLeave(chip())
    wait(CLOSE_DELAY * 2)
    expect(panel()).not.toBeNull()
    fireEvent.click(chip())
    expect(panel()).toBeNull()
  })

  it('keeps the panel\'s height cap across re-renders when the window is too short for it', () => {
    const tall = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains('svc-pop') ? (parseFloat(this.style.maxHeight) || 2000) : 0 },
    })
    try {
      setup()
      const p = open()
      expect(p.style.maxHeight).not.toBe('')
      fireEvent.click(within(p).getByRole('button', { name: 'More for Bugs this week' }))
      expect(p.style.maxHeight).not.toBe('')
      fireEvent.click(within(p).getByRole('button', { name: 'More for Bugs this week' }))
      expect(p.style.maxHeight).not.toBe('')
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', tall)
    }
  })

  it('opened from the keyboard, moves focus into the panel; Tab out of both closes it', () => {
    setup()
    chip().focus()
    fireEvent.keyDown(chip(), { key: 'Enter' })
    expect(panel()!.contains(document.activeElement)).toBe(true)
    const outside = document.createElement('button')
    document.body.append(outside)
    act(() => outside.focus())
    expect(panel()).toBeNull()
    outside.remove()
  })

  it('keeps focus in the panel after a view\'s menu action, so the next Esc closes the panel, not the window', () => {
    const h = setup()
    chip().focus()
    fireEvent.keyDown(chip(), { key: 'Enter' })
    const p = panel()!
    fireEvent.click(within(p).getByRole('button', { name: 'More for My reviews' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move down' }))
    expect(h.onMove).toHaveBeenCalledWith('v2', 1)
    expect(document.activeElement).toBe(within(p).getByRole('button', { name: 'More for My reviews' }))
    // Renamed with Enter: focus goes back to the view's ···.
    fireEvent.click(within(p).getByRole('button', { name: 'More for My reviews' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const box = screen.getByRole('textbox', { name: 'Rename My reviews' })
    fireEvent.change(box, { target: { value: 'Reviews' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(document.activeElement).toBe(within(p).getByRole('button', { name: 'More for My reviews' }))
    // A filter taken off: the panel keeps focus.
    fireEvent.click(within(p).getByRole('button', { name: 'Remove Needs me' }))
    expect(p.contains(document.activeElement)).toBe(true)
  })

  it('puts focus back on the chip after Save changes, Revert or Switch to', () => {
    setup({ tokens: { ...same, filters: ['needsMe', 'bugs'] } })
    for (const name of ['Save changes', 'Revert', /^My reviews/]) {
      chip().focus()
      fireEvent.keyDown(chip(), { key: 'Enter' })
      const b = within(panel()!).getByRole('button', { name })
      b.focus()
      fireEvent.click(b)
      expect(panel()).toBeNull()
      expect(chip()).toHaveFocus()
    }
  })

  it('does not open while the bar is naming a view', () => {
    setup({ disabled: true })
    fireEvent.mouseEnter(chip())
    wait(OPEN_DELAY * 2)
    fireEvent.click(chip())
    expect(panel()).toBeNull()
  })

  it('disables Move up on the first view of all', () => {
    setup({ view: views[1], tokens: { view: 'table', project: null, filters: ['review'] } })
    fireEvent.click(within(open('My reviews')).getByRole('button', { name: 'More for Acme App, Needs me' }))
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toBeDisabled()
  })

  it('renames inline: Enter saves, Esc cancels, an empty name keeps the old one', () => {
    const h = setup()
    const rename = (name: string) => {
      fireEvent.click(within(open()).getByRole('button', { name: `More for ${name}` }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
      return screen.getByRole('textbox', { name: `Rename ${name}` })
    }
    let box = rename('My reviews')
    fireEvent.change(box, { target: { value: 'Reviews' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(h.onRename).toHaveBeenCalledWith('v2', 'Reviews')
    box = rename('My reviews')
    fireEvent.change(box, { target: { value: 'Nope' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    box = rename('My reviews')
    fireEvent.change(box, { target: { value: '  ' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(h.onRename).toHaveBeenCalledTimes(1)
  })

  it('moves through a view\'s menu with the arrows and closes it with Esc, back on its ··· button, the panel still open', () => {
    setup()
    const more = within(open()).getByRole('button', { name: 'More for My reviews' })
    fireEvent.click(more)
    const items = screen.getAllByRole('menuitem')
    expect(items[0]).toHaveFocus()
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(items[1]).toHaveFocus()
    fireEvent.keyDown(items[1], { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(panel()).not.toBeNull()
    expect(screen.getByRole('button', { name: 'More for My reviews' })).toHaveFocus()
  })

  it('keeps a long name whole in the chip and the rows, for the ellipsis to cut', () => {
    const long = 'A very long saved view name that will never fit in the chip at all'
    setup({ view: { ...views[0], name: long }, views: [{ ...views[0], name: long }, { ...views[1], name: long + ' 2' }] })
    expect(screen.getByRole('button', { name: `${long}, saved view` }).querySelector('.svc-n')).toHaveTextContent(long)
    fireEvent.click(screen.getByRole('button', { name: `${long}, saved view` }))
    expect(screen.getByRole('dialog').querySelector('.svc-row .grow')).toHaveTextContent(long + ' 2')
  })

  it('closes when told to, as when the bar opens its suggestions', () => {
    const h = setup({ closeSignal: 0 })
    open()
    h.rerender({ closeSignal: 1 })
    expect(panel()).toBeNull()
  })

  it('says when it opens and closes', () => {
    const onOpenChange = vi.fn()
    setup({ onOpenChange })
    fireEvent.click(chip())
    expect(onOpenChange).toHaveBeenLastCalledWith(true)
    fireEvent.click(chip())
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it('closes on a press outside the chip and the panel', () => {
    setup()
    open()
    fireEvent.mouseDown(document.body)
    expect(panel()).toBeNull()
  })
})
