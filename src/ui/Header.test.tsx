import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { ReadyNotice } from '../state/viewState'
import { board, projects, today } from '../preview/fixtures'
import { BoardView } from './board/BoardView'
import { Header, noticeText, type HeaderProps } from './Header'

const props = (over: Partial<HeaderProps> = {}): HeaderProps => ({
  mode: board.mode, today, projects, filterProjectId: null, onFilter: () => {}, doneWindowDays: 7, theme: 'light',
  onToggleTheme: () => {}, onOpenSettings: () => {}, lastUpdated: null, onRefresh: () => {}, notice: null,
  onSignIn: () => {}, ...over,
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

describe('Header', () => {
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
})
