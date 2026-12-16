import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import octicons from '@primer/octicons'
import type { ReadyNotice } from '../state/viewState'
import { board, projects, today } from '../preview/fixtures'
import { BoardView } from './board/BoardView'
import { TableView } from './table/TableView'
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
