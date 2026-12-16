import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import octicons from '@primer/octicons'
import type { ReadyNotice } from '../state/viewState'
import { board, projects, today } from '../preview/fixtures'
import { BoardView } from './board/BoardView'
import { TableView } from './table/TableView'
import { browseBounds } from '../rules/browse'
import { Header, greeting, noticeText, type HeaderProps } from './Header'

const props = (over: Partial<HeaderProps> = {}): HeaderProps => ({
  mode: board.mode, today, projects, filterProjectId: null, onFilter: () => {}, doneWindowDays: 7, theme: 'system',
  onCycleTheme: () => {}, onOpenSettings: () => {}, lastUpdated: null, onRefresh: () => {}, notice: null,
  onSignIn: () => {}, view: 'board', onView: () => {}, ...over,
})

describe('noticeText', () => {
  // 10:42 in the test zone (+07:00).
  it.each<[ReadyNotice, string]>([
    [{ kind: 'offline', since: '2026-12-16T03:42:00Z' }, 'Offline, showing data from 10:42'],
    [{ kind: 'scope', missing: ['read:project'] }, "Your token can't read projects. Add the read:project scope."],
    [{ kind: 'auth' }, 'GitHub refused the token. Sign in again.'],
  ])('%o', (notice, text) => {
    expect(noticeText(notice)).toBe(text)
  })
})

describe('greeting', () => {
  // Local time, in the test zone.
  it.each([
    [0, 0, 'Good evening'], [4, 59, 'Good evening'], [5, 0, 'Good morning'], [11, 59, 'Good morning'],
    [12, 0, 'Good afternoon'], [17, 59, 'Good afternoon'], [18, 0, 'Good evening'], [23, 59, 'Good evening'],
  ])('%i:%i is %s', (h, m, text) => {
    expect(greeting(new Date(2026, 11, 16, h, m))).toBe(text)
  })
})

describe('Header', () => {
  it('greets by the time of day, with the date beside it and the brand mark before it', () => {
    const { container } = render(<Header {...props({ today: new Date(2026, 11, 16, 14, 5) })} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Good afternoon$/)
    expect(screen.getByText('Wednesday, 16 December')).toHaveClass('hdate')
    const brand = container.querySelector('.brand')!
    expect(brand).toHaveTextContent('Dayline')
    const d = /d="([^"]+)"/.exec(octicons['issue-tracks'].heights[16]!.path)![1]
    expect(brand.querySelector('path')!.getAttribute('d')).toBe(d)
    // Brand, then the hairline, then the greeting.
    expect(brand.nextElementSibling).toHaveClass('brand-rule')
  })

  it.each([
    ['system', 'device-desktop', 'Theme: System'],
    ['light', 'sun', 'Theme: Daylight'],
    ['dark', 'moon', 'Theme: Night shift'],
  ] as const)('names the %s theme and shows its icon', (theme, icon, label) => {
    const onCycleTheme = vi.fn()
    render(<Header {...props({ theme, onCycleTheme })} />)
    const button = screen.getByRole('button', { name: label })
    expect(button).toHaveAttribute('title', label)
    const d = /d="([^"]+)"/.exec(octicons[icon].heights[16]!.path)![1]
    expect(button.querySelector('path')!.getAttribute('d')).toBe(d)
    fireEvent.click(button)
    expect(onCycleTheme).toHaveBeenCalledTimes(1)
  })

  it('lays the header out on one row: brand, greeting and date, week bar, then the window controls', () => {
    const { container } = render(<Header {...props({ controls: <button type="button" aria-label="Collapse" title="Collapse (E)">x</button> })} />)
    const row = container.querySelector('.hd-row')!
    const parts = [...row.children].map((c) => c.className || c.tagName.toLowerCase())
    expect(parts).toEqual(['brand', 'brand-rule', 'h1', 'hdate', 'vh', 'week', 'wc'])
    const controls = row.querySelector('.wc')!
    expect(within(controls as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('aria-label')))
      .toEqual(['Theme: System', 'Settings menu', 'Collapse'])
    // The view switch, the project filter and the update time sit on the bar under it.
    const bar = container.querySelector('.hd-bar') as HTMLElement
    expect(within(bar).getByRole('group', { name: 'View' })).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: /All projects/ })).toBeInTheDocument()
  })

  it('says what Done covers in the week bar tooltip and to screen readers, not in a line of its own', () => {
    const { container } = render(<Header {...props()} />)
    expect(container.querySelector('.sub')).toBeNull()
    const text = 'This week across 3 projects. No sprints on these boards, so Done covers the last 7 days.'
    expect(screen.getByRole('group', { name: 'Days' })).toHaveAttribute('title', text)
    expect(container.querySelector('.hd-row > .vh')).toHaveTextContent(text)
  })

  it('names the sprint and the days left beside its dates', () => {
    const mode = { kind: 'sprint' as const, title: 'Sprint 12', start: '2026-12-10', end: '2026-12-17', daysLeft: 1 }
    const { container } = render(<Header {...props({ mode })} />)
    expect(container.querySelector('.sprint-dates')).toHaveTextContent('10 DecSprint 12, 1 day left17 Dec')
  })

  it('gives every icon button a tooltip and a name', () => {
    const { container } = render(<Header {...props({ lastUpdated: '2026-12-16T03:34:00Z' })} />)
    for (const button of container.querySelectorAll('button.ib')) {
      expect(button).toHaveAttribute('aria-label')
      expect(button).toHaveAttribute('title')
    }
    expect(container.querySelectorAll('button.ib')).toHaveLength(2)
  })

  it('opens settings, quits, and lists the keys from the settings menu', () => {
    const onOpenSettings = vi.fn()
    const onQuit = vi.fn()
    render(<Header {...props({ onOpenSettings, onQuit })} />)
    const gear = screen.getByRole('button', { name: 'Settings menu' })
    expect(gear).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(gear)
    expect(gear).toHaveAttribute('aria-expanded', 'true')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings' }))
    const keys = screen.getByRole('list', { name: 'Keyboard shortcuts' })
    expect(within(keys).getAllByRole('listitem').map((k) => k.textContent)).toEqual([
      'J KNext and previous card', '[ ]Another day, or the arrow keys', 'EExpand or collapse', '/Find a project', 'EscBack to today, then close',
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Quit Dayline ⌘Q' }))
    expect(onQuit).toHaveBeenCalledTimes(1)
    fireEvent.click(gear)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('list', { name: 'Keyboard shortcuts' })).toBeNull()
  })

  it('closes the settings menu with Esc, back on the gear, without letting Esc go further', () => {
    render(<Header {...props()} />)
    const gear = screen.getByRole('button', { name: 'Settings menu' })
    fireEvent.click(gear)
    const esc = fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(esc).toBe(false)
    expect(gear).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(gear)
  })

  it('closes the settings menu when focus leaves it and the gear', () => {
    render(<><Header {...props()} /><button type="button">Elsewhere</button></>)
    const gear = screen.getByRole('button', { name: 'Settings menu' })
    fireEvent.click(gear)
    const settings = screen.getByRole('button', { name: 'Settings' })
    // Moving within the menu, or back to the gear, keeps it open.
    fireEvent.blur(settings, { relatedTarget: gear })
    expect(gear).toHaveAttribute('aria-expanded', 'true')
    fireEvent.blur(settings, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) })
    expect(gear).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps the settings menu open on a blur with nowhere to go, as a click on a button gives in WebKit', () => {
    render(<Header {...props()} />)
    const gear = screen.getByRole('button', { name: 'Settings menu' })
    fireEvent.click(gear)
    fireEvent.blur(screen.getByRole('button', { name: 'Settings' }), { relatedTarget: null })
    expect(gear).toHaveAttribute('aria-expanded', 'true')
  })

  it('runs an item clicked while another item has focus', () => {
    const onQuit = vi.fn()
    render(<Header {...props({ onQuit })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings menu' }))
    const settings = screen.getByRole('button', { name: 'Settings' })
    expect(document.activeElement).toBe(settings)
    const quit = screen.getByRole('button', { name: 'Quit Dayline ⌘Q' })
    // WebKit does not focus a clicked button: the focused item blurs to nowhere, then the click lands.
    fireEvent.mouseDown(quit)
    fireEvent.blur(settings, { relatedTarget: null })
    fireEvent.click(quit)
    expect(onQuit).toHaveBeenCalledTimes(1)
  })

  it('marks past, today and future days for the week bar', () => {
    const { container } = render(<Header {...props()} />)
    expect([...container.querySelectorAll('.week .day')].map((d) => d.className)).toEqual([
      'day past', 'day past', 'day today', 'day future', 'day future',
    ])
  })

  it('offers Sign in on the auth notice', () => {
    const onSignIn = vi.fn()
    render(<Header {...props({ notice: { kind: 'auth' }, onSignIn })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(onSignIn).toHaveBeenCalledTimes(1)
  })

  it('has no Sign in button on the offline notice', () => {
    render(<Header {...props({ notice: { kind: 'offline', since: '2026-12-16T03:42:00Z' } })} />)
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  })

  it('ignores J and K while the project menu is open', () => {
    render(<><Header {...props()} /><BoardView board={board} onOpen={() => {}} /></>)
    fireEvent.keyDown(document.body, { key: 'j' })
    const first = document.activeElement
    expect(first).toHaveAttribute('data-card')
    fireEvent.click(screen.getByRole('button', { name: /All projects/ }))
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.activeElement).toBe(document.body)
  })

  it('switches between Board and Table with a pressed segmented control', () => {
    const onView = vi.fn()
    render(<Header {...props({ view: 'table', onView })} />)
    const group = screen.getByRole('group', { name: 'View' })
    expect(within(group).getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true')
    const boardButton = within(group).getByRole('button', { name: 'Board' })
    expect(boardButton).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(boardButton)
    expect(onView).toHaveBeenCalledWith('board')
  })

  it('keeps J and K working while a parent row is expanded in the table', () => {
    const parent = board.cells.work.progress.find((c) => c.parent)!
    render(<><Header {...props({ view: 'table' })} />
      <TableView board={board} hidden={[]} onHiddenChange={() => {}} onOpen={() => {}} /></>)
    fireEvent.click(screen.getByRole('button', { name: `Show sub-issues of #${parent.item.number}` }))
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.activeElement).toHaveAttribute('data-card')
  })

  it('ignores J and K in the table while the Columns menu in the header is open', () => {
    const Host = () => {
      const [host, setHost] = useState<HTMLElement | null>(null)
      return (<><Header {...props({ view: 'table', toolsSlot: setHost })} />
        <TableView board={board} hidden={[]} onHiddenChange={() => {}} onOpen={() => {}} menuHost={host} /></>)
    }
    render(<Host />)
    const columns = screen.getByRole('button', { name: 'Columns' })
    expect(columns.closest('header')).not.toBeNull()
    fireEvent.click(columns)
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.activeElement).toBe(document.body)
  })
})

describe('Header: browsing days', () => {
  // The fixtures' today is Wednesday 16 December 2026.
  const bounds = browseBounds(board.mode, today)
  const browse = (over: Partial<NonNullable<HeaderProps['browse']>> = {}): HeaderProps['browse'] =>
    ({ day: null, bounds, loading: false, onSelect: () => {}, ...over })
  const days = () => within(screen.getByRole('group', { name: 'Days' })).getAllByRole('button')

  it('makes each weekday a button, today pressed', () => {
    render(<Header {...props({ browse: browse() })} />)
    expect(days().map((d) => d.getAttribute('aria-label'))).toEqual([
      'Show Monday 14 December', 'Show Tuesday 15 December', 'Show Wednesday 16 December', 'Show Thursday 17 December',
      'Show Friday 18 December',
    ])
    expect(days().map((d) => d.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false', 'false'])
  })

  it('selects a day, and today as null', () => {
    const onSelect = vi.fn()
    render(<Header {...props({ browse: browse({ onSelect }) })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show Tuesday 15 December' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show Wednesday 16 December' }))
    expect(onSelect.mock.calls).toEqual([['2026-12-15'], [null]])
  })

  it("shows the browsed day's week", () => {
    render(<Header {...props({ browse: browse({ day: '2026-12-09' }) })} />)
    expect(days()[0]).toHaveAccessibleName('Show Monday 7 December')
    expect(screen.getByRole('button', { name: 'Show Wednesday 9 December' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('disables days out of reach', () => {
    render(<Header {...props({ browse: browse({ day: '2026-11-18', bounds: { ...bounds, min: '2026-11-18' } }) })} />)
    expect(days().map((d) => (d as HTMLButtonElement).disabled)).toEqual([true, true, false, false, false])
  })

  it('says which past day it shows, what In progress means, and goes back to today', () => {
    const onSelect = vi.fn()
    render(<Header {...props({ browse: browse({ day: '2026-12-15', onSelect }) })} />)
    const bar = screen.getByRole('status')
    expect(bar).toHaveTextContent('Showing Tuesday, 15 December')
    expect(bar).toHaveTextContent('In progress shows how things are now.')
    fireEvent.click(within(bar).getByRole('button', { name: 'Back to today' }))
    expect(onSelect).toHaveBeenCalledWith(null)
  })

  it('says it is loading an older day', () => {
    render(<Header {...props({ browse: browse({ day: '2026-12-01', loading: true }) })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading Tuesday…')
  })

  it('names a future day without the In progress note', () => {
    render(<Header {...props({ browse: browse({ day: '2026-12-18' }) })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Showing Friday, 18 December')
    expect(screen.getByRole('status')).not.toHaveTextContent('In progress')
  })

  it("makes a sprint's days buttons, keeping to the sprint", () => {
    const mode = { kind: 'sprint' as const, title: 'Sprint 12', start: '2026-12-10', end: '2026-12-17', daysLeft: 1 }
    render(<Header {...props({ mode, browse: browse({ bounds: browseBounds(mode, today) }) })} />)
    expect(days().map((d) => d.getAttribute('aria-label'))).toEqual([
      'Show Thursday 10 December', 'Show Friday 11 December', 'Show Monday 14 December', 'Show Tuesday 15 December',
      'Show Wednesday 16 December', 'Show Thursday 17 December',
    ])
  })
})

describe('Header: the day banner', () => {
  const bounds = browseBounds(board.mode, today)

  it('keeps an empty live region on today, so the banner is announced when it appears', () => {
    const { rerender } = render(<Header {...props({ browse: { day: null, bounds, loading: false, onSelect: () => {} } })} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    const region = screen.getByRole('status')
    rerender(<Header {...props({ browse: { day: '2026-12-15', bounds, loading: false, onSelect: () => {} } })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Showing Tuesday, 15 December')
    expect(region.isConnected).toBe(true)
  })

  it('says an older day could not be loaded, and tries again', () => {
    const onRetry = vi.fn()
    render(<Header {...props({ browse: { day: '2026-12-01', bounds, loading: false, failed: true, onRetry, onSelect: () => {} } })} />)
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't load Tuesday.")
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
