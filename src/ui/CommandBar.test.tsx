import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import type { Card } from '../domain/types'
import type { SavedView, ViewTokens } from '../rules/filters'
import type { QueryContext } from '../rules/queryMatch'
import { CommandBar, fuzzyMatch, type CommandBarProps } from './CommandBar'
import { Icon } from './Icon'

// Invented projects, views and issues.
const projects = [
  { id: 'P_app', title: 'Acme App', colorIndex: 0 },
  { id: 'P_relay', title: 'Acme Relay', colorIndex: 2 },
  { id: 'P_ds', title: 'Design system', colorIndex: 1 },
]
const views: SavedView[] = [
  { id: 'v1', name: 'Release prep', view: 'board', project: 'P_app', filters: ['needsMe'] },
  { id: 'v2', name: 'My reviews', view: 'table', project: null, filters: ['review'] },
]
const items = [
  { number: 412, title: 'Export button stays disabled', url: 'https://github.com/acme/app/issues/412', repo: 'acme/app' },
  { number: 41, title: 'Release notes draft', url: 'https://github.com/acme/app/issues/41', repo: 'acme/app' },
]

function Harness(over: Partial<CommandBarProps> & { start?: ViewTokens; spy?: (t: ViewTokens) => void }) {
  const [tokens, setTokens] = useState<ViewTokens>(over.start ?? { view: 'board', project: null, filters: [] })
  return (
    <CommandBar
      tokens={tokens} onTokens={(t) => { setTokens(t); over.spy?.(t) }} projects={projects} views={views}
      appliedViewId={null} onApplyView={() => {}} items={items} onOpen={() => {}} defaultViewId={null}
      viewActions={{ onUpdate() {}, onRename() {}, onDelete() {}, onMakeDefault() {}, onMove() {} }} {...over}
    />
  )
}

const box = () => screen.getByRole('combobox', { name: 'Filter or jump to' })
const options = () => screen.queryAllByRole('option')
/** Group names in order, each also reachable by its accessible name (the heading must label it). */
const groupNames = () => {
  const names = screen.getAllByRole('group').filter((g) => g.getAttribute('aria-labelledby')).map((g) => within(g).getByRole('presentation', { hidden: true }).textContent ?? '')
  for (const name of names) expect(screen.getByRole('group', { name })).toBeInTheDocument()
  return names
}

describe('fuzzyMatch', () => {
  it('prefers a run at a word start, then inside a word, then scattered letters', () => {
    expect(fuzzyMatch('Acme Relay', 're')).toEqual({ hits: [5, 6], score: 0 })
    expect(fuzzyMatch('My reviews', 're')).toEqual({ hits: [3, 4], score: 0 })
    expect(fuzzyMatch('Created by me', 're')).toEqual({ hits: [1, 2], score: 1 })
    expect(fuzzyMatch('Design system', 'dsy')).toEqual({ hits: [0, 2, 8], score: 2 })
    expect(fuzzyMatch('Board', 'xyz')).toBeNull()
    // Short queries need a run: two scattered letters match nearly everything.
    expect(fuzzyMatch('All projects', 're')).toBeNull()
  })
})

describe('CommandBar', () => {
  it('keeps the input to itself: no shortcuts button, those live in the footer', () => {
    render(<Harness />)
    expect(screen.queryByRole('button', { name: 'Keyboard shortcuts' })).toBeNull()
  })

  it('names the keys of Board and Table', () => {
    render(<Harness />)
    const seg = screen.getByRole('group', { name: 'Board or table' })
    expect(within(seg).getByRole('button', { name: 'Board' })).toHaveAttribute('aria-keyshortcuts', 'Meta+1')
    expect(within(seg).getByRole('button', { name: 'Table' })).toHaveAttribute('aria-keyshortcuts', 'Meta+2')
  })

  it('is a combobox with the placeholder, closed until asked', () => {
    render(<Harness />)
    expect(box()).toHaveAttribute('placeholder', 'Filter or jump to…')
    expect(box()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('opens with ⌘K and with /, and focuses the bar', () => {
    render(<Harness />)
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    expect(box()).toHaveFocus()
    expect(box()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(box(), { key: 'Escape' })
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(box()).not.toHaveFocus()
    fireEvent.keyDown(document.body, { key: '/' })
    expect(box()).toHaveFocus()
    expect(screen.getByRole('listbox')).toHaveAttribute('id', box().getAttribute('aria-controls'))
  })

  it('groups suggestions as View, Projects, Filters and Views, with the matched letters bold', () => {
    render(<Harness />)
    fireEvent.change(box(), { target: { value: 're' } })
    // Filter fields (repo:, reason:) and title search come after the bar's own groups.
    expect(groupNames()).toEqual(['Projects', 'Filters', 'Views', 'Go to', 'Fields', 'Search'])
    const relay = options().find((o) => o.textContent === 'Acme Relay')!
    expect(relay.querySelector('mark')?.textContent).toBe('Re')
    expect(options().map((o) => o.textContent)).toContain('Review requested')
    fireEvent.change(box(), { target: { value: '' } })
    // Empty, the bar's own groups first, then every field it can filter by.
    expect(groupNames()).toEqual(['View', 'Projects', 'Filters', 'Views', 'Fields'])
  })

  it('says beforehand that another project replaces the one in scope, and swaps it on pick', () => {
    const spy = vi.fn()
    const { unmount } = render(<Harness spy={spy} start={{ view: 'board', project: 'P_app', filters: [] }} />)
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    const projectsGroup = screen.getByRole('group', { name: 'Projects' })
    const opt = (label: string) => within(projectsGroup).getAllByRole('option').find((o) => o.querySelector('.grow')?.textContent === label)!
    expect(opt('Acme Relay').querySelector('.sg-hint')).toHaveTextContent('Replaces Acme App')
    expect(opt('Design system').querySelector('.sg-hint')).toHaveTextContent('Replaces Acme App')
    // The current project's own option: checked, no hint. All projects is no project: no hint either.
    expect(opt('Acme App').querySelector('.sg-hint')).toBeNull()
    expect(opt('Acme App')).toHaveAttribute('aria-checked', 'true')
    expect(opt('All projects').querySelector('.sg-hint')).toBeNull()
    fireEvent.click(opt('Acme Relay'))
    expect(spy).toHaveBeenLastCalledWith({ view: 'board', project: 'P_relay', filters: [] })
    unmount()
    // No project in scope: no hints.
    render(<Harness />)
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    expect(within(screen.getByRole('group', { name: 'Projects' })).getAllByRole('option').some((o) => o.querySelector('.sg-hint'))).toBe(false)
  })

  it('shows at most six per group', () => {
    render(<Harness />)
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    const filters = screen.getAllByRole('group').find((g) => g.textContent?.startsWith('Filters'))!
    expect(within(filters).getAllByRole('option')).toHaveLength(6)
  })

  it('moves with the arrows, keeps aria-activedescendant on the active option, and applies with Enter', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    fireEvent.change(box(), { target: { value: 'needs' } })
    expect(box().getAttribute('aria-activedescendant')).toBe(options()[0].id)
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(spy).toHaveBeenLastCalledWith({ view: 'board', project: null, filters: ['needsMe'] })
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(box().getAttribute('aria-activedescendant')).toBe(options()[1].id)
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    expect(box().getAttribute('aria-activedescendant')).toBe(options()[0].id)
  })

  it('shows the tokens with a remove button each, the view token without one', () => {
    render(<Harness start={{ view: 'board', project: 'P_app', filters: ['assigned', 'needsMe'] }} />)
    const toks = screen.getByRole('group', { name: 'Current view' })
    expect(toks.textContent).toBe('Acme AppAssigned to meNeeds me')
    expect(within(toks).getAllByRole('button').map((b) => b.getAttribute('aria-label')))
      .toEqual(['Remove Acme App', 'Remove Assigned to me', 'Remove Needs me'])
    // The remove button is the Octicon x, not a character.
    expect(screen.getByRole('button', { name: 'Remove Needs me' }).querySelector('svg')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Assigned to me' }))
    expect(toks.textContent).toBe('Acme AppNeeds me')
  })

  it('removes the last token with Backspace in an empty bar', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} start={{ view: 'board', project: 'P_app', filters: ['bugs'] }} />)
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(spy).toHaveBeenLastCalledWith({ view: 'board', project: 'P_app', filters: [] })
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(spy).toHaveBeenLastCalledWith({ view: 'board', project: null, filters: [] })
    fireEvent.change(box(), { target: { value: 'x' } })
    spy.mockClear()
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(spy).not.toHaveBeenCalled()
  })

  it('shows Board and Table side by side, the current one pressed, and switches with one click or ⌘1 and ⌘2', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    const seg = screen.getByRole('group', { name: 'Board or table' })
    const [boardBtn, tableBtn] = within(seg).getAllByRole('button')
    expect(boardBtn).toHaveAccessibleName('Board')
    expect(tableBtn).toHaveAccessibleName('Table')
    expect(boardBtn).toHaveAttribute('aria-pressed', 'true')
    expect(tableBtn).toHaveAttribute('aria-pressed', 'false')
    expect(boardBtn).toHaveClass('seg', 'seg-on')
    expect(tableBtn).toHaveClass('seg')
    expect(tableBtn).not.toHaveClass('seg-on')
    expect(boardBtn).toHaveAttribute('title', 'Board (⌘1)')
    expect(tableBtn).toHaveAttribute('title', 'Table (⌘2)')
    fireEvent.click(tableBtn)
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'table' }))
    // The current one is already chosen: clicking it changes nothing.
    spy.mockClear()
    fireEvent.click(within(seg).getByRole('button', { name: 'Table' }))
    expect(within(seg).getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(seg).getByRole('button', { name: 'Table' }))
    expect(spy).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: '1', code: 'Digit1', metaKey: true })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'board' }))
    fireEvent.keyDown(document.body, { key: '2', code: 'Digit2', metaKey: true })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'table' }))
  })

  it('leaves ⌘K to another text field, but takes it from inside the bar', () => {
    render(<><input aria-label="Other field" /><Harness /></>)
    const other = screen.getByRole('textbox', { name: 'Other field' })
    other.focus()
    fireEvent.keyDown(other, { key: 'k', metaKey: true })
    expect(other).toHaveFocus()
    expect(box()).toHaveAttribute('aria-expanded', 'false')
    box().focus()
    const k = fireEvent.keyDown(box(), { key: 'k', metaKey: true })
    expect(k).toBe(false)
    expect(box()).toHaveAttribute('aria-expanded', 'true')
  })

  it('closes the list when focus tabs out, but not on a focus change with no target (a WebKit click)', () => {
    render(<><Harness /><button type="button">Elsewhere</button></>)
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    expect(box()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.blur(box(), { relatedTarget: null })
    expect(box()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.blur(box(), { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) })
    expect(box()).toHaveAttribute('aria-expanded', 'false')
  })

  it('goes to an issue by number or by title, through the opener', () => {
    const onOpen = vi.fn()
    render(<Harness onOpen={onOpen} />)
    fireEvent.change(box(), { target: { value: '#41' } })
    const go = screen.getByRole('group', { name: 'Go to' })
    // The exact number first, then the ones it starts.
    expect(within(go).getAllByRole('option').map((o) => o.textContent)).toEqual(['#41 Release notes draftacme/app', '#412 Export button stays disabledacme/app'])
    fireEvent.click(within(go).getAllByRole('option')[0])
    expect(onOpen).toHaveBeenCalledWith('https://github.com/acme/app/issues/41')
    fireEvent.change(box(), { target: { value: 'notes' } })
    expect(options().map((o) => o.textContent)).toEqual(['#41 Release notes draftacme/app', 'Titles containing “notes”'])
  })

  it('applies a saved view from the Views group', () => {
    const onApplyView = vi.fn()
    render(<Harness onApplyView={onApplyView} />)
    fireEvent.change(box(), { target: { value: 'release' } })
    fireEvent.click(options().find((o) => o.textContent === 'Release prep')!)
    expect(onApplyView).toHaveBeenCalledWith('v1')
  })

  it('says so when nothing matches; from two letters, titles can still be searched', () => {
    render(<Harness />)
    fireEvent.change(box(), { target: { value: 'x' } })
    expect(screen.getByRole('listbox')).toHaveTextContent('No matches. Try a project, a filter or #123.')
    fireEvent.change(box(), { target: { value: 'zzzz' } })
    expect(options().map((o) => o.textContent)).toEqual(['Titles containing “zzzz”'])
  })

  it('keeps Esc to itself: the first closes the list, the second leaves the bar', () => {
    const outside = vi.fn()
    render(<Harness />)
    window.addEventListener('keydown', outside)
    box().focus()
    fireEvent.change(box(), { target: { value: 'a' } })
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box()).toHaveFocus()
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(box()).not.toHaveFocus()
    expect(outside.mock.calls.every(([e]) => (e as KeyboardEvent).defaultPrevented)).toBe(true)
    window.removeEventListener('keydown', outside)
  })

  it('saves the tokens as a view from the star, naming it inline with a sensible name', async () => {
    const onSaveView = vi.fn()
    render(<Harness onSaveView={onSaveView} suggestedName="Acme App, Needs me" />)
    fireEvent.click(screen.getByRole('button', { name: 'Save as a view' }))
    const name = await screen.findByRole('textbox', { name: 'Name for the saved view' })
    expect(name).toHaveValue('Acme App, Needs me')
    expect(screen.queryByRole('combobox')).toBeNull()
    fireEvent.change(name, { target: { value: 'Morning' } })
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(onSaveView).toHaveBeenCalledWith('Morning')
    expect(box()).toHaveValue('')
  })

  it('cancels naming with Esc, saving nothing', () => {
    const onSaveView = vi.fn()
    render(<Harness onSaveView={onSaveView} suggestedName="All projects" />)
    fireEvent.click(screen.getByRole('button', { name: 'Save as a view' }))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name for the saved view' }), { key: 'Escape' })
    expect(onSaveView).not.toHaveBeenCalled()
    expect(box()).toBeInTheDocument()
  })

  it('shows the applied view as a token that can be removed', () => {
    const onApplyView = vi.fn()
    render(<Harness appliedViewId="v2" onApplyView={onApplyView} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove view My reviews' }))
    expect(onApplyView).toHaveBeenCalledWith(null)
  })

  it('shows an applied view as one chip, without its own project and filters beside it', () => {
    render(<Harness appliedViewId="v1" start={{ view: 'board', project: 'P_app', filters: ['needsMe'] }} />)
    const toks = screen.getByRole('group', { name: 'Current view' })
    expect(toks.children).toHaveLength(1)
    expect(within(toks).getByRole('button', { name: 'Release prep, saved view' })).toBeInTheDocument()
    expect(toks.querySelector('.svc-dot')).toBeNull()
  })

  it('beside an edited view, shows only what was added, and dots the chip', () => {
    render(<Harness appliedViewId="v1" start={{ view: 'board', project: 'P_app', filters: ['needsMe', 'bugs'] }} />)
    const toks = screen.getByRole('group', { name: 'Current view' })
    expect([...toks.children].map((c) => c.textContent)).toEqual(['Release prep', 'Bugs only'])
    expect(toks.querySelector('.svc-dot')).not.toBeNull()
  })

  it('shows another project beside an edited view, as it is not the view\'s own', () => {
    render(<Harness appliedViewId="v1" start={{ view: 'board', project: 'P_relay', filters: ['needsMe'] }} />)
    const toks = screen.getByRole('group', { name: 'Current view' })
    expect([...toks.children].map((c) => c.textContent)).toEqual(['Release prep', 'Acme Relay'])
  })

  it('Backspace in an empty bar takes the added filter first, then the view', () => {
    const onApplyView = vi.fn()
    const spy = vi.fn()
    render(<Harness appliedViewId="v1" onApplyView={onApplyView} spy={spy} start={{ view: 'board', project: 'P_app', filters: ['needsMe', 'bugs'] }} />)
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(spy).toHaveBeenLastCalledWith({ view: 'board', project: 'P_app', filters: ['needsMe'] })
    expect(onApplyView).not.toHaveBeenCalled()
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(onApplyView).toHaveBeenCalledWith(null)
  })

  it('opening the view\'s panel closes the suggestions, and opening the suggestions closes the panel', () => {
    render(<Harness appliedViewId="v1" start={{ view: 'board', project: 'P_app', filters: ['needsMe'] }} />)
    fireEvent.change(box(), { target: { value: 'a' } })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Release prep, saved view' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opening the view\'s panel by hover keeps what is typed in the bar', () => {
    vi.useFakeTimers()
    try {
      render(<Harness appliedViewId="v1" start={{ view: 'board', project: 'P_app', filters: ['needsMe'] }} />)
      fireEvent.change(box(), { target: { value: 'rel' } })
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Release prep, saved view' }))
      act(() => { vi.advanceTimersByTime(300) })
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(box()).toHaveValue('rel')
    } finally { vi.useRealTimers() }
  })

  it('does not open the view\'s panel while naming a new view, so the name being typed stays', async () => {
    render(<Harness appliedViewId="v1" onSaveView={() => {}} suggestedName="Morning" start={{ view: 'board', project: 'P_app', filters: ['needsMe'] }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save as a view' }))
    const name = await screen.findByRole('textbox', { name: 'Name for the saved view' })
    fireEvent.click(screen.getByRole('button', { name: 'Release prep, saved view' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(name).toHaveValue('Morning')
  })

  it('deleting the applied view from its panel closes it and puts focus in the input', () => {
    function Live() {
      const [list, setList] = useState(views)
      const [applied, setApplied] = useState<string | null>('v2')
      return (
        <Harness
          views={list} appliedViewId={applied} start={{ view: 'table', project: null, filters: ['review'] }}
          viewActions={{ onUpdate() {}, onRename() {}, onMakeDefault() {}, onMove() {}, onDelete: (id) => { setList(list.filter((v) => v.id !== id)); if (id === applied) setApplied(null) } }}
        />
      )
    }
    render(<Live />)
    fireEvent.click(screen.getByRole('button', { name: 'My reviews, saved view' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'More for My reviews' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: 'My reviews, saved view' })).toBeNull()
    expect(box()).toHaveFocus()
  })

  it('"Save as new view" in the panel starts the naming prompt, under the filled star', async () => {
    render(<Harness appliedViewId="v1" onSaveView={() => {}} suggestedName="Release prep 2" start={{ view: 'board', project: 'P_app', filters: ['needsMe', 'bugs'] }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Release prep, saved view' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save as new view' }))
    const name = await screen.findByRole('textbox', { name: 'Name for the saved view' })
    expect(name).toHaveValue('Release prep 2')
    const filled = render(<Icon name="star-fill" />).container.querySelector('svg')!.innerHTML
    expect(document.querySelector('.cmd-i')!.innerHTML).toBe(filled)
  })

  it('marks saved views with the star in the Views group', () => {
    render(<Harness />)
    fireEvent.change(box(), { target: { value: 'release' } })
    const star = render(<Icon name="star" />).container.querySelector('svg')!.innerHTML
    expect(options().find((o) => o.textContent === 'Release prep')!.querySelector('svg')!.innerHTML).toBe(star)
  })

  it('offers the card sizes under View, the current one checked, and applies one without a token', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} start={{ view: 'board', project: null, filters: [], size: 'medium' }} />)
    fireEvent.change(box(), { target: { value: 'size' } })
    // No project here has a Size field, so there is no size: to suggest.
    expect(groupNames()).toEqual(['View', 'Search'])
    const sizes = within(screen.getByRole('group', { name: 'View' })).getAllByRole('option')
    expect(sizes.map((o) => o.textContent)).toEqual(['Size: Small', 'Size: Medium', 'Size: Large'])
    expect(sizes.map((o) => o.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    fireEvent.click(options()[2])
    expect(spy).toHaveBeenLastCalledWith({ view: 'board', project: null, filters: [], size: 'large' })
    expect(within(screen.getByRole('group', { name: 'Current view' })).queryByText(/Large/)).toBeNull()
  })

  it('reads tokens without a size as medium', () => {
    render(<Harness />)
    fireEvent.change(box(), { target: { value: 'size: m' } })
    expect(options().find((o) => o.textContent === 'Size: Medium')).toHaveAttribute('aria-checked', 'true')
  })
})

describe('CommandBar motion', () => {
  it('marks each token for the pop-in and shrink-away, clipped by the token row', () => {
    const { container } = render(<Harness start={{ view: 'board', project: 'P_app', filters: ['bugs', 'needsMe'] }} />)
    expect([...container.querySelectorAll('.tok')].map((t) => t.getAttribute('data-flip'))).toEqual(['project', 'bugs', 'needsMe'])
    expect(container.querySelector('.toks')).toHaveAttribute('data-flip-clip')
  })

  it('slides one highlight to the active option, by transform, instead of painting each row', () => {
    const top = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      const i = /-o(\d+)$/.exec(this.id)?.[1]
      return i === undefined ? 0 : 6 + Number(i) * 30
    })
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => 30)
    const { container } = render(<Harness />)
    fireEvent.click(box())
    const hl = container.querySelector('.sg-hl') as HTMLElement
    expect(hl).toHaveAttribute('aria-hidden', 'true')
    expect(hl.style.transform).toBe('translateY(6px)')
    expect(hl.style.height).toBe('30px')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(hl.style.transform).toBe('translateY(66px)')
    top.mockRestore()
    height.mockRestore()
  })
})

describe('CommandBar: the day chip', () => {
  const chip = () => document.querySelector('.toks .day-tok') as HTMLElement | null

  it('shows a past day as the first chip, in the week bar\'s short style; its × goes back to today', () => {
    const onBack = vi.fn()
    render(<Harness start={{ view: 'board', project: null, filters: ['bugs'] }} day={{ day: '2026-12-15', loading: false, onBack }} />)
    expect(chip()).toHaveTextContent('Tue 15 Dec')
    expect(document.querySelector('.toks')!.firstElementChild).toBe(chip())
    const back = within(chip()!).getByRole('button', { name: 'Back to today' })
    expect(back).toHaveAttribute('title', 'Back to today (Esc)')
    fireEvent.click(back)
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(box()).toHaveFocus()
  })

  it('has no day chip on today', () => {
    render(<Harness />)
    expect(chip()).toBeNull()
  })

  it('marks the chip busy while the day loads', () => {
    render(<Harness day={{ day: '2026-12-15', loading: true, onBack: () => {} }} />)
    expect(chip()).toHaveAttribute('aria-busy', 'true')
  })

  it('offers Try again in the chip when the day could not be loaded', () => {
    const onRetry = vi.fn()
    render(<Harness day={{ day: '2026-12-15', loading: false, failed: true, onRetry, onBack: () => {} }} />)
    expect(chip()).toHaveClass('bad')
    fireEvent.click(within(chip()!).getByRole('button', { name: "Couldn't load Tuesday. Try again" }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('CommandBar: GitHub filters', () => {
  const card = (id: string, labels: string[]): Card => ({
    key: id, row: 'work', lane: 'next', isBug: false, project: null, alsoIn: 0, signal: null, parent: null,
    item: {
      id, kind: 'issue', number: 1, repo: 'acme/app', title: 't', url: '', state: 'open', closedReason: null, closedAt: null,
      updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels, reasons: [], parentId: null, subIssues: [], subIssuesTotal: 0,
      pulls: [], people: [], projectValues: [],
    },
  })
  const queryContext: QueryContext = {
    projects: [{
      id: 'P_app', number: 1, title: 'Acme App', owner: 'acme', url: '', colorIndex: 0, statusFields: [], iteration: null,
      size: null, estimateFieldName: null, targetDateFieldName: null, priority: { fieldName: 'Priority', options: ['P0', 'P1'] },
    }],
    viewer: 'jo-park', today: new Date(2026, 11, 16, 10),
  }
  const cards = [card('a', ['bug', 'backend'])]
  const bar = (over: Parameters<typeof Harness>[0] = {}) => render(<Harness cards={cards} queryContext={queryContext} {...over} />)
  const toks = () => screen.getByRole('group', { name: 'Current view' })

  it('turns field:value into a chip on Enter, and empties the input', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.change(box(), { target: { value: 'label:bugs-only' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:bugs-only'] }))
    expect(box()).toHaveValue('')
    expect(within(toks()).getByRole('button', { name: 'Remove label:bugs-only' })).toBeInTheDocument()
  })

  it('offers only fields and values while a qualifier is typed, and Enter on a value makes the chip', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.change(box(), { target: { value: 'label:b' } })
    expect(groupNames()).toEqual(['Label'])
    expect(options().map((o) => o.textContent)).toEqual(['label:bug', 'label:backend'])
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:bug'] }))
  })

  it('lists every field last when the bar opens empty, and picking one fills it in', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true })
    expect(groupNames()).toEqual(['View', 'Projects', 'Filters', 'Views', 'Fields'])
    const fields = within(screen.getByRole('group', { name: 'Fields' })).getAllByRole('option')
    expect(fields.length).toBeGreaterThan(6)
    const priority = fields.find((o) => o.textContent?.startsWith('priority:'))!
    expect(priority).toHaveTextContent('P0, P1')
    fireEvent.click(priority)
    expect(box()).toHaveValue('priority:')
    expect(spy).not.toHaveBeenCalled()
    expect(options().map((o) => o.textContent)).toEqual(['priority:P0', 'priority:P1'])
  })

  it('Enter on a field name fills it in and keeps the list open, making no chip', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.change(box(), { target: { value: 'prio' } })
    expect(options()[0]).toHaveTextContent('priority:')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(box()).toHaveValue('priority:')
    expect(spy).not.toHaveBeenCalled()
    expect(options().map((o) => o.textContent)).toEqual(['priority:P0', 'priority:P1'])
  })

  it('keeps plain words for what they did, with title search last', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.change(box(), { target: { value: 'export' } })
    expect(options()[0]).toHaveTextContent('#412 Export button stays disabled')
    expect(groupNames().slice(-1)).toEqual(['Search'])
    const search = options()[options().length - 1]
    expect(search).toHaveTextContent('Titles containing “export”')
    fireEvent.click(search)
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['export'] }))
  })

  it('splits a pasted GitHub filter into chips, in order', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.paste(box(), { clipboardData: { getData: () => 'label:bug -status:Done milestone:v2' } })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:bug', '-status:Done', 'milestone:v2'] }))
    expect(box()).toHaveValue('')
  })

  it('leaves a pasted plain phrase in the input', () => {
    const spy = vi.fn()
    bar({ spy })
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.assign(paste, { clipboardData: { getData: () => 'release notes' } })
    box().dispatchEvent(paste)
    expect(paste.defaultPrevented).toBe(false)
    expect(spy).not.toHaveBeenCalled()
  })

  it('keeps a filter it cannot apply as a warning chip that says why, on focus too', () => {
    bar({ start: { view: 'board', project: null, filters: [], query: ['label:bug', 'milestone:v2'] } })
    const ok = within(toks()).getByText('label:bug').closest('.tok')!
    const off = within(toks()).getByText('milestone:v2').closest('.tok') as HTMLElement
    expect(ok).not.toHaveClass('q-off')
    expect(off).toHaveClass('q', 'q-off')
    expect(off).toHaveAccessibleDescription("isn't applied: Dayline doesn't read milestones")
    fireEvent.focus(off)
    const pop = document.querySelector('.cmd-pop')!
    expect(pop).toHaveTextContent("milestone:v2 isn't applied: Dayline doesn't read milestones")
    expect(pop.querySelector('.sg-f')).toHaveTextContent('EnterEditDeleteRemoveEscClose')
  })

  it('Enter or a click on a chip edits it in place; Delete removes it', () => {
    const spy = vi.fn()
    bar({ spy, start: { view: 'board', project: null, filters: [], query: ['label:bug', 'is:pr'] } })
    const chip = within(toks()).getByText('label:bug').closest('.tok') as HTMLElement
    fireEvent.keyDown(chip, { key: 'Enter' })
    expect(box()).toHaveValue('label:bug')
    expect(spy).not.toHaveBeenCalled()
    fireEvent.change(box(), { target: { value: 'label:docs' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    // Where it was, not at the end.
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:docs', 'is:pr'] }))
    fireEvent.click(within(toks()).getByText('is:pr'))
    expect(box()).toHaveValue('is:pr')
    fireEvent.keyDown(box(), { key: 'Escape' })
    const pr = within(toks()).getByText('is:pr').closest('.tok') as HTMLElement
    fireEvent.keyDown(pr, { key: 'Delete' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:docs'] }))
  })

  it('a chip clicked, changed and entered is replaced, even after an earlier edit was cancelled', () => {
    const spy = vi.fn()
    bar({ spy, start: { view: 'board', project: null, filters: [], query: ['label:bug', 'is:pr', '-status:Done'] } })
    fireEvent.click(within(toks()).getByText('is:pr'))
    fireEvent.keyDown(box(), { key: 'Escape' })
    fireEvent.click(within(toks()).getByText('is:pr'))
    fireEvent.change(box(), { target: { value: 'is:issue' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:bug', 'is:issue', '-status:Done'] }))
  })

  it('-has: typed and entered stays negated', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.change(box(), { target: { value: '-has:label' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['-has:label'] }))
  })

  it('Esc while editing a chip keeps the chip as it was', () => {
    const spy = vi.fn()
    bar({ spy, start: { view: 'board', project: null, filters: [], query: ['label:bug'] } })
    fireEvent.keyDown(within(toks()).getByText('label:bug').closest('.tok')!, { key: 'Enter' })
    fireEvent.change(box(), { target: { value: 'label:x' } })
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(spy).not.toHaveBeenCalled()
    expect(within(toks()).getByText('label:bug')).toBeInTheDocument()
    expect(box()).toHaveValue('')
  })

  it('makes a chip of each filter typed in one go, on Enter or a space after each', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.change(box(), { target: { value: 'label:bug -status:Done' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:bug', '-status:Done'] }))
    fireEvent.change(box(), { target: { value: 'is:pr ' } })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:bug', '-status:Done', 'is:pr'] }))
    expect(box()).toHaveValue('')
    // A space inside quotes is part of the value.
    fireEvent.change(box(), { target: { value: 'status:"In ' } })
    expect(box()).toHaveValue('status:"In ')
  })

  it('keeps a filter typed in full over a looser suggestion, and Tab picks the highlighted one', () => {
    const spy = vi.fn()
    bar({ spy })
    fireEvent.change(box(), { target: { value: 'updated:>@today-7d' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['updated:>@today-7d'] }))
    fireEvent.change(box(), { target: { value: 'label:ba' } })
    fireEvent.keyDown(box(), { key: 'Tab' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['updated:>@today-7d', 'label:backend'] }))
  })

  it('takes the last chip off with Backspace in an empty input', () => {
    const spy = vi.fn()
    bar({ spy, start: { view: 'board', project: null, filters: ['bugs'], query: ['label:bug'] } })
    fireEvent.keyDown(box(), { key: 'Backspace' })
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ filters: ['bugs'], query: [] }))
  })

  it('beside an applied view, shows only the qualifiers added to it', () => {
    const withQuery: SavedView[] = [{ ...views[0], query: ['label:bug'] }, views[1]]
    bar({ views: withQuery, appliedViewId: 'v1', start: { view: 'board', project: 'P_app', filters: ['needsMe'], query: ['label:bug', 'is:pr'] } })
    expect([...toks().children].map((c) => c.textContent)).toEqual(['Release prep', 'is:pr'])
  })
})
