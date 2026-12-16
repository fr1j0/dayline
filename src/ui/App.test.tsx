import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { board } from '../preview/fixtures'
import type { ViewState } from '../state/viewState'
import { DEFAULT_SETTINGS } from '../state/settings'

const invokeMock = vi.fn(async () => undefined)
let state: ViewState = { kind: 'ready', board, notice: null }
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...(a as [])) }))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }))
const listeners = new Map<string, () => void>()
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, cb: () => void) => { listeners.set(name, cb); return () => listeners.delete(name) }),
}))
const signOutMock = vi.fn(async () => {})
vi.mock('../state/useMyWork', () => ({
  useMyWork: () => ({
    state, refresh: () => {}, lastUpdated: null, settings: DEFAULT_SETTINGS, setSettings: () => {},
    signOut: signOutMock, projects: [],
  }),
}))

const { default: App } = await import('./App')

beforeEach(() => {
  invokeMock.mockClear()
  signOutMock.mockClear()
  listeners.clear()
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})

describe('App', () => {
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
})
