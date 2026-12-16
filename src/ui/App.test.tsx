import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { board } from '../preview/fixtures'
import type { ViewState } from '../state/viewState'
import { DEFAULT_SETTINGS, type Settings } from '../state/settings'

const invokeMock = vi.fn(async () => undefined)
let state: ViewState = { kind: 'ready', board, notice: null }
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...(a as [])) }))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }))
const listeners = new Map<string, () => void>()
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, cb: () => void) => { listeners.set(name, cb); return () => listeners.delete(name) }),
}))
const signOutMock = vi.fn(async () => {})
let settings: Settings = DEFAULT_SETTINGS
const setSettingsMock = vi.fn((s: Settings) => { settings = s })
vi.mock('./signin/SignIn', () => ({
  SignIn: ({ onSignedIn }: { onSignedIn(): void }) => <button type="button" onClick={onSignedIn}>Signed in</button>,
}))
vi.mock('../state/useMyWork', () => ({
  useMyWork: () => ({
    state, refresh: () => {}, lastUpdated: null, settings, setSettings: setSettingsMock,
    signOut: signOutMock, projects: [],
  }),
}))

const { default: App } = await import('./App')

beforeEach(() => {
  invokeMock.mockClear()
  signOutMock.mockClear()
  setSettingsMock.mockClear()
  settings = DEFAULT_SETTINGS
  listeners.clear()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})

describe('App', () => {
  it('cycles the theme setting from the header, starting at System', () => {
    state = { kind: 'ready', board, notice: null }
    const { rerender } = render(<App />)
    for (const [label, next] of [['System', 'light'], ['Daylight', 'dark'], ['Night shift', 'system']] as const) {
      fireEvent.click(screen.getByRole('button', { name: `Theme: ${label}` }))
      expect(setSettingsMock).toHaveBeenLastCalledWith(expect.objectContaining({ theme: next }))
      rerender(<App />)
    }
  })

  it('saves a folded board row in settings and shows it folded', () => {
    state = { kind: 'ready', board, notice: null }
    const { rerender } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Your reviews/ }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, collapsedRows: ['reviews'] })
    rerender(<App />)
    expect(screen.getByRole('button', { name: /^Your reviews/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('turns the menu-bar dot on when something needs the user', async () => {
    state = { kind: 'ready', board: { ...board, needsYou: 3 }, notice: null }
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('tray_set_attention', { on: true }))
  })

  it('turns the dot off when nothing does', async () => {
    state = { kind: 'ready', board: { ...board, needsYou: 0 }, notice: null }
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('tray_set_attention', { on: false }))
  })

  it('opens settings from the header gear and goes back to the board', () => {
    state = { kind: 'ready', board, notice: null }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
  })

  it('opens settings when the panel asks for them', async () => {
    state = { kind: 'ready', board, notice: null }
    render(<App />)
    await waitFor(() => expect(listeners.has('open-settings')).toBe(true))
    act(() => listeners.get('open-settings')!())
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
  })

  it('signs out from settings', () => {
    state = { kind: 'ready', board, notice: null }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOutMock).toHaveBeenCalledTimes(1)
  })

  it('ignores the panel asking for settings while signed out', async () => {
    state = { kind: 'signed_out' }
    const { rerender } = render(<App />)
    await waitFor(() => expect(listeners.has('open-settings')).toBe(true))
    act(() => listeners.get('open-settings')!())
    state = { kind: 'ready', board, notice: null }
    rerender(<App />)
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
  })

  it('shows the board after signing in again from settings', () => {
    state = { kind: 'ready', board, notice: null }
    const { rerender } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    state = { kind: 'signed_out' }
    rerender(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Signed in' }))
    state = { kind: 'ready', board, notice: null }
    rerender(<App />)
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
  })

  it('says so when signing in again fails to sign out first', async () => {
    signOutMock.mockRejectedValueOnce(new Error('keychain'))
    state = { kind: 'error', message: 'GitHub refused the token.', canRetry: false }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not sign out. Try again.'))
  })

  it('says so when the notice sign-in fails to sign out first', async () => {
    signOutMock.mockRejectedValueOnce(new Error('keychain'))
    state = { kind: 'ready', board, notice: { kind: 'auth' } }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not sign out. Try again.'))
  })
})
