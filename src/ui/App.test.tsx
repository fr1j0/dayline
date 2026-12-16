import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { board } from '../preview/fixtures'
import type { ViewState } from '../state/viewState'
import { DEFAULT_SETTINGS, type Settings } from '../state/settings'
import type { Browse } from '../state/useMyWork'
import { browseBounds } from '../rules/browse'
import { SHORTCUTS } from './shortcuts'
import { pickLane } from './panel/YourDay'

const invokeMock = vi.fn(async (..._a: unknown[]) => undefined)
const hideMock = vi.fn(async () => undefined)
let state: ViewState = { kind: 'ready', board, notice: null }
let yourDay: typeof board | null = board
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ hide: hideMock, onResized: async () => () => {} }),
}))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }))
const signOutMock = vi.fn(async () => {})
const refreshMock = vi.fn()
const refreshNowMock = vi.fn(async () => 'ok' as const)
let settings: Settings = DEFAULT_SETTINGS
const setSettingsMock = vi.fn((s: Settings) => { settings = s })
const selectMock = vi.fn()
const stepMock = vi.fn()
let browse: Browse
let projects: { id: string; title: string; colorIndex: number }[] = []
vi.mock('./signin/SignIn', () => ({
  SignIn: ({ onSignedIn }: { onSignedIn(): void }) => <button type="button" onClick={onSignedIn}>Signed in</button>,
}))
vi.mock('../state/useMyWork', () => ({
  useMyWork: () => ({
    state, refresh: refreshMock, refreshNow: refreshNowMock, lastUpdated: null, settings, setSettings: setSettingsMock,
    signOut: signOutMock, projects, browse, goTo: [], name: 'Rowan', yourDay,
  }),
}))

const { default: App } = await import('./App')

const EXPANDED: Settings = { ...DEFAULT_SETTINGS, expanded: true }
const key = (k: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key: k, ...init })
const calls = (cmd: string) => invokeMock.mock.calls.filter(([c]) => c === cmd)
/** Expanded, Settings sits in the gear's menu. */
const openSettings = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Settings menu' }))
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
}

beforeEach(() => {
  projects = []
  invokeMock.mockClear()
  hideMock.mockClear()
  signOutMock.mockClear()
  refreshMock.mockClear()
  refreshNowMock.mockClear()
  setSettingsMock.mockClear()
  settings = DEFAULT_SETTINGS
  state = { kind: 'ready', board, notice: null }
  yourDay = board
  selectMock.mockClear()
  stepMock.mockClear()
  browse = {
    day: null, loading: false, failed: false, retry: vi.fn(), bounds: browseBounds(board.mode, new Date(2026, 11, 16, 10)),
    select: selectMock, step: stepMock,
  }
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})

describe('the collapsed dropdown', () => {
  it('opens on "Your day", not the full board', () => {
    render(<App />)
    expect(document.querySelector('.yd')).not.toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: /: hello Rowan$/ })).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('asks the window for the collapsed width', async () => {
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_size', expect.objectContaining({ width: 560 })))
  })

  it('is not resizable, and collapsing keeps the remembered expanded size', async () => {
    settings = { ...DEFAULT_SETTINGS, expanded: true, expandedSize: { w: 1300, h: 860 } }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, expandedSize: { w: 1300, h: 860 } })
    invokeMock.mockClear()
    render(<App />)
    await waitFor(() => expect(calls('dropdown_set_size').length).toBeGreaterThan(0))
    for (const [, args] of calls('dropdown_set_size')) expect(args).toMatchObject({ width: 560, resizable: false })
  })

  it('expands from the header button and remembers it', () => {
    const { rerender } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, expanded: true })
    rerender(<App />)
    expect(screen.getByRole('combobox', { name: 'Filter or jump to' })).toBeInTheDocument()
  })

  it('expands with E, but not while typing or with a modifier', () => {
    render(<App />)
    const input = document.body.appendChild(document.createElement('input'))
    key('e', {}, input)
    key('e', { metaKey: true })
    expect(setSettingsMock).not.toHaveBeenCalled()
    key('e')
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, expanded: true })
    input.remove()
  })

  it('opens settings expanded, from the footer gear', () => {
    const { rerender } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, expanded: true })
    rerender(<App />)
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
  })

  it('shows skeleton lanes, with the controls, until the board is ready', () => {
    state = { kind: 'loading' }
    const { container } = render(<App />)
    expect(screen.getByRole('status', { name: 'Loading your work' })).toBeInTheDocument()
    expect(container.querySelectorAll('.yd .sk-card').length).toBeGreaterThanOrEqual(3)
    expect(screen.queryByText(/Loading your work\./)).toBeNull()
    expect(screen.getByRole('button', { name: 'Expand' })).toBeInTheDocument()
  })

  it('shows a skeleton board, shaped like medium cards, on first load when expanded', () => {
    state = { kind: 'loading' }
    settings = EXPANDED
    const { container } = render(<App />)
    expect(screen.getByRole('status', { name: 'Loading your work' })).toBeInTheDocument()
    const cols = container.querySelectorAll('.board .col')
    expect(cols).toHaveLength(3)
    for (const col of cols) expect(col.querySelectorAll('.sk-card.md').length).toBeGreaterThan(0)
    // Nothing in it is announced or focusable but the status.
    expect(container.querySelector('.board [tabindex], .board button')).toBeNull()
  })

  it('offers Try again after a failed refresh', () => {
    state = { kind: 'error', message: 'GitHub could not be reached.', canRetry: true }
    render(<App />)
    expect(screen.getByText('GitHub could not be reached.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refreshMock).toHaveBeenCalledTimes(1)
  })

  it('holds Try again while GitHub rate-limits, saying when it retries', () => {
    state = { kind: 'error', message: 'GitHub rate limit reached. Retrying at 14:05.', canRetry: true, retryAt: '2026-12-16T07:05:00Z' }
    render(<App />)
    expect(screen.getByText('GitHub rate limit reached. Retrying at 14:05.')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Try again' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('title', 'Dayline retries by itself at 14:05, when the GitHub rate limit resets')
    fireEvent.click(button)
    expect(refreshMock).not.toHaveBeenCalled()
  })

  it('offers Sign in again when GitHub refused the token', () => {
    state = { kind: 'error', message: 'GitHub refused the token. Sign in again.', canRetry: false }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }))
    expect(signOutMock).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})

describe('the expanded dropdown', () => {
  it('shows the Dayline brand mark only when expanded', () => {
    settings = DEFAULT_SETTINGS
    const { container, unmount } = render(<App />)
    expect(container.querySelector('.yd')).not.toBeNull()
    expect(container.querySelector('.brand')).toBeNull()
    expect(screen.queryByText('Dayline')).toBeNull()
    unmount()
    settings = EXPANDED
    const expanded = render(<App />)
    expect(expanded.container.querySelector('.brand')).toHaveTextContent('Dayline')
  })

  beforeEach(() => { settings = EXPANDED })

  it('asks the window for the full size', async () => {
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_size', { width: 1100, height: 720, resizable: true }))
  })

  it('asks for the size the user last resized it to', async () => {
    settings = { ...EXPANDED, expandedSize: { w: 1300, h: 860 } }
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_size', { width: 1300, height: 860, resizable: true }))
  })

  it('collapses from the header button and with E', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith(DEFAULT_SETTINGS)
    settings = EXPANDED
    setSettingsMock.mockClear()
    key('E')
    expect(setSettingsMock).toHaveBeenLastCalledWith(DEFAULT_SETTINGS)
  })

  it('cycles the theme setting from the header, starting at System', () => {
    const { rerender } = render(<App />)
    for (const [label, next] of [['System', 'light'], ['Daylight', 'dark'], ['Night shift', 'system']] as const) {
      fireEvent.click(screen.getByRole('button', { name: `Theme: ${label}` }))
      expect(setSettingsMock).toHaveBeenLastCalledWith(expect.objectContaining({ theme: next }))
      rerender(<App />)
    }
  })

  it('saves a folded card group in settings and shows it folded in every column', () => {
    const { rerender } = render(<App />)
    fireEvent.click(screen.getAllByRole('button', { name: /^Your reviews \d+$/ })[0])
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, foldedGroups: ['reviews'] })
    rerender(<App />)
    for (const head of screen.getAllByRole('button', { name: /^Your reviews \d+$/ })) {
      expect(head).toHaveAttribute('aria-expanded', 'false')
    }
  })

  it('opens settings from the header gear and goes back to the board', () => {
    render(<App />)
    openSettings()
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
  })

  it('leaves settings with Esc instead of closing the dropdown', () => {
    render(<App />)
    openSettings()
    key('Escape')
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
    expect(hideMock).not.toHaveBeenCalled()
  })

  it('signs out from settings', () => {
    render(<App />)
    openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOutMock).toHaveBeenCalledTimes(1)
  })

  it('shows the board after signing in again from settings', () => {
    const { rerender } = render(<App />)
    openSettings()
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

  it('quits from the settings menu; the footer only hints at ⌘Q', () => {
    render(<App />)
    expect(screen.getByRole('contentinfo')).toHaveTextContent('⌘Q Quit')
    expect(within(screen.getByRole('contentinfo')).queryByRole('button', { name: /Quit/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Settings menu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Quit Dayline ⌘Q' }))
    expect(calls('app_quit')).toHaveLength(1)
  })

  it('leaves the open settings menu to Esc, without closing the dropdown', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings menu' }))
    key('Escape', {}, document.activeElement!)
    expect(hideMock).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Settings menu' })).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('the command bar', () => {
  it('keeps its tokens in settings, the last used ones for the next launch', () => {
    settings = EXPANDED
    render(<App />)
    const bar = screen.getByRole('combobox', { name: 'Filter or jump to' })
    fireEvent.change(bar, { target: { value: 'bugs only' } })
    fireEvent.keyDown(bar, { key: 'Enter' })
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, filters: ['bugs'] })
    // The mock does not re-render with the saved settings, so this starts from the same tokens.
    fireEvent.click(within(screen.getByRole('group', { name: 'Board or table' })).getByRole('button', { name: 'Table' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, view: 'table' })
  })

  it('applies a saved view with its tokens', () => {
    const v = { id: 'v1', name: 'Release prep', view: 'table' as const, project: 'P_app', filters: ['needsMe' as const] }
    settings = { ...EXPANDED, savedViews: [v] }
    render(<App />)
    const bar = screen.getByRole('combobox', { name: 'Filter or jump to' })
    fireEvent.change(bar, { target: { value: 'release' } })
    fireEvent.keyDown(bar, { key: 'Enter' })
    expect(setSettingsMock).toHaveBeenLastCalledWith({
      ...settings, view: 'table', filterProjectId: 'P_app', filters: ['needsMe'], appliedViewId: 'v1',
    })
  })

  it('applies a view whose project is gone without it, keeping the rest, and not as edited', () => {
    projects = [{ id: 'P_app', title: 'Acme App', colorIndex: 0 }]
    const v = { id: 'v1', name: 'Old project', view: 'table' as const, project: 'P_gone', filters: ['bugs' as const] }
    settings = { ...EXPANDED, savedViews: [v] }
    const { unmount } = render(<App />)
    const bar = screen.getByRole('combobox', { name: 'Filter or jump to' })
    fireEvent.change(bar, { target: { value: 'old project' } })
    fireEvent.keyDown(bar, { key: 'Enter' })
    expect(setSettingsMock).toHaveBeenLastCalledWith({
      ...settings, view: 'table', filterProjectId: null, filters: ['bugs'], appliedViewId: 'v1',
    })
    unmount()
    settings = setSettingsMock.mock.lastCall![0]
    render(<App />)
    expect(screen.queryByText('edited')).toBeNull()
  })

  it('saves the tokens as a view from the star and applies it', async () => {
    settings = { ...EXPANDED, filters: ['bugs'] }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Save as a view' }))
    const name = await screen.findByRole('textbox', { name: 'Name for the saved view' })
    expect(name).toHaveValue('Bugs only')
    fireEvent.keyDown(name, { key: 'Enter' })
    const saved = setSettingsMock.mock.lastCall![0]
    expect(saved.savedViews).toEqual([{ id: expect.stringMatching(/^v-/), name: 'Bugs only', view: 'board', project: null, filters: ['bugs'], size: 'medium' }])
    expect(saved.appliedViewId).toBe(saved.savedViews[0].id)
  })

  it('shows the edited view with Save, which stores the current tokens in it', () => {
    const v = { id: 'v1', name: 'Release prep', view: 'board' as const, project: null, filters: ['needsMe' as const] }
    settings = { ...EXPANDED, savedViews: [v], appliedViewId: 'v1', filters: ['bugs'] }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes to Release prep' }))
    expect(setSettingsMock.mock.lastCall![0].savedViews).toEqual([{ ...v, filters: ['bugs'], size: 'medium' }])
  })

  it("removing the applied view's token takes its filters and project off too, and keeps the layout", () => {
    const v = { id: 'v1', name: 'Assigned to me', view: 'table' as const, project: 'p1', filters: ['assigned' as const] }
    settings = { ...EXPANDED, view: 'table', cardSize: 'small', savedViews: [v], appliedViewId: 'v1', filterProjectId: 'p1', filters: ['assigned'] }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove view Assigned to me' }))
    expect(setSettingsMock.mock.lastCall![0]).toMatchObject({
      appliedViewId: null, filters: [], filterProjectId: null, view: 'table', cardSize: 'small',
    })
  })

  it('makes a view the default, and deleting it clears the default and the applied view', () => {
    const v = { id: 'v1', name: 'Release prep', view: 'board' as const, project: null, filters: [] }
    settings = { ...EXPANDED, savedViews: [v], appliedViewId: 'v1' }
    const { rerender } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'More for Release prep' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Make default' }))
    expect(setSettingsMock.mock.lastCall![0].defaultViewId).toBe('v1')
    rerender(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'More for Release prep' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(setSettingsMock.mock.lastCall![0]).toMatchObject({ savedViews: [], defaultViewId: null, appliedViewId: null })
  })

  it('is not in "Your day"', () => {
    render(<App />)
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('applies a saved view\'s card size; a view saved before sizes is medium', () => {
    const big = { id: 'v1', name: 'Big', view: 'board' as const, project: null, filters: [], size: 'large' as const }
    const old = { id: 'v2', name: 'Old', view: 'board' as const, project: null, filters: [] }
    settings = { ...EXPANDED, cardSize: 'small', savedViews: [big, old] }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Big/ }))
    expect(setSettingsMock.mock.lastCall![0]).toMatchObject({ cardSize: 'large', appliedViewId: 'v1' })
    fireEvent.click(screen.getByRole('button', { name: /^Old/ }))
    expect(setSettingsMock.mock.lastCall![0]).toMatchObject({ cardSize: 'medium', appliedViewId: 'v2' })
  })

  it('marks the applied view edited when only the card size changed', () => {
    const v = { id: 'v1', name: 'Release prep', view: 'board' as const, project: null, filters: [], size: 'medium' as const }
    settings = { ...EXPANDED, savedViews: [v], appliedViewId: 'v1', cardSize: 'large' }
    render(<App />)
    expect(screen.getByText('edited')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes to Release prep' }))
    expect(setSettingsMock.mock.lastCall![0].savedViews).toEqual([{ ...v, size: 'large' }])
  })
})

describe('the expanded frame', () => {
  it('stacks a fixed header, the content area and the footer; the board sits in the content area', () => {
    settings = EXPANDED
    const { container } = render(<App />)
    const app = container.querySelector('main.app')!
    const parts = [...app.children].map((c) => c.className)
    expect(parts[0]).toBe('hd')
    expect(parts[parts.length - 2]).toBe('content')
    expect(parts[parts.length - 1]).toBe('app-ft')
    expect(app.querySelector('.content .board')).not.toBeNull()
    // No update time anywhere; Refresh sits in the footer.
    expect(app).not.toHaveTextContent(/Updated|Not updated yet/)
    expect(within(app.querySelector('.app-ft') as HTMLElement).getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
  })

  it('puts the offline note once, in the fixed area above the content, not in the footer too', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'offline', since: '2026-12-16T03:20:00Z' } }
    const { container } = render(<App />)
    const note = container.querySelector('main.app > .notice')!
    expect(note).toHaveTextContent('Offline')
    expect(note.compareDocumentPosition(container.querySelector('.content')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByText(/^Offline/)).toHaveLength(1)
    expect(container.querySelector('.app-ft')).not.toHaveTextContent('Offline')
  })

  it('runs a full refresh from the footer button, and says up to date once it lands', async () => {
    settings = EXPANDED
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(refreshNowMock).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: 'Up to date' })).toBeInTheDocument()
  })

  it('refreshes from the collapsed footer too, through the same full refresh', () => {
    settings = DEFAULT_SETTINGS
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(refreshNowMock).toHaveBeenCalledTimes(1)
  })

  it('answers ⌘R while rate-limited: nothing is fetched, and the pause is announced', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } }
    const { container } = render(<App />)
    expect(key('r', { metaKey: true })).toBe(false)
    expect(refreshNowMock).not.toHaveBeenCalled()
    expect(container.querySelector('.app-ft [aria-live="polite"]')).toHaveTextContent(/^Refresh paused until/)
  })

  it('offers no Refresh in Your day when the token was refused: Sign in again is the way on', () => {
    settings = DEFAULT_SETTINGS
    state = { kind: 'error', message: 'GitHub refused the token.', canRetry: false }
    render(<App />)
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
  })

  it('holds the button while rate-limited, asking for nothing', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Refresh paused until/ }))
    expect(refreshNowMock).not.toHaveBeenCalled()
  })

  it('sets the card size from the footer and with ⌘− and ⌘=, remembering it', () => {
    settings = EXPANDED
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Small cards' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, cardSize: 'small' })
    key('=', { code: 'Equal', metaKey: true })
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, cardSize: 'large' })
    expect(document.querySelector('.board')).toHaveClass('size-medium')
  })

  it('gives the table the card size as its row height', () => {
    settings = { ...EXPANDED, view: 'table', cardSize: 'large' }
    const { container } = render(<App />)
    expect(container.querySelector('table.tbl')).toHaveClass('size-large')
  })

  it('has no footer in "Your day" beyond its own', () => {
    render(<App />)
    expect(document.querySelector('.app-ft')).toBeNull()
    expect(document.querySelector('.yd-ft')).not.toBeNull()
  })
})

describe('the dropdown window', () => {
  it('closes with Esc', () => {
    render(<App />)
    key('Escape')
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('closes with Esc when pinned too', () => {
    settings = { ...DEFAULT_SETTINGS, pinned: true }
    render(<App />)
    key('Escape')
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('quits from the footer and with Cmd+Q, but not with another modifier too', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Quit Dayline ⌘Q' }))
    key('q', { metaKey: true })
    expect(calls('app_quit')).toHaveLength(2)
    key('Q', { metaKey: true, shiftKey: true })
    key('q', { metaKey: true, altKey: true })
    key('q', { metaKey: true, ctrlKey: true })
    expect(calls('app_quit')).toHaveLength(2)
  })

  it('stays open on blur while signed out, so a token can be made in the browser, and Esc still closes it', async () => {
    state = { kind: 'signed_out' }
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_pinned', { pinned: true }))
    expect(calls('dropdown_set_pinned').some(([, a]) => (a as { pinned: boolean }).pinned === false)).toBe(false)
    key('Escape')
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('pins from the header, saves it, and tells the window', async () => {
    const { rerender } = render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_pinned', { pinned: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep open' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, pinned: true })
    rerender(<App />)
    expect(screen.getByRole('button', { name: 'Keep open' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_pinned', { pinned: true }))
  })

  it('opens itself once for sign-in when there is no token', async () => {
    state = { kind: 'signed_out' }
    const { rerender } = render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_show'))
    rerender(<App />)
    expect(screen.getByRole('button', { name: 'Signed in' })).toBeInTheDocument()
    expect(calls('dropdown_show')).toHaveLength(1)
  })

  it('opens nothing by itself when signed in', async () => {
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_pinned', { pinned: false }))
    expect(calls('dropdown_show')).toHaveLength(0)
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
})

describe('browsing days', () => {
  it('chooses a day from the chips in "Your day"', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Show Tuesday 15 December' }))
    expect(selectMock).toHaveBeenCalledWith('2026-12-15')
  })

  it('chooses a day from the week bar when expanded', () => {
    settings = EXPANDED
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Show Monday 14 December' }))
    expect(selectMock).toHaveBeenCalledWith('2026-12-14')
  })

  it('returns to today with Esc before closing the dropdown', () => {
    browse = { ...browse, day: '2026-12-15' }
    render(<App />)
    key('Escape')
    expect(selectMock).toHaveBeenCalledWith(null)
    expect(hideMock).not.toHaveBeenCalled()
  })

  it('leaves settings with Esc first, keeping the browsed day', () => {
    browse = { ...browse, day: '2026-12-15' }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    key('Escape')
    expect(selectMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
    key('Escape')
    expect(selectMock).toHaveBeenCalledWith(null)
    expect(hideMock).not.toHaveBeenCalled()
  })

  it('leaves Esc to a text field first', () => {
    browse = { ...browse, day: '2026-12-15' }
    render(<App />)
    const input = document.createElement('input')
    document.body.appendChild(input)
    key('Escape', {}, input)
    expect(selectMock).not.toHaveBeenCalled()
    input.remove()
  })

  it('closes an open greeting card with Esc before going back to today or closing', () => {
    vi.useFakeTimers()
    browse = { ...browse, day: '2026-12-15' }
    render(<App />)
    fireEvent.mouseEnter(screen.getAllByRole('term')[0])
    act(() => { vi.advanceTimersByTime(900) })
    key('Escape')
    expect(selectMock).not.toHaveBeenCalled()
    expect(hideMock).not.toHaveBeenCalled()
    key('Escape')
    expect(selectMock).toHaveBeenCalledWith(null)
    vi.useRealTimers()
  })

  it('closes the brief\'s open item with Esc on today, without closing the dropdown', () => {
    render(<App />)
    const ref = document.querySelector<HTMLElement>('.bf-text .bf-ref')!
    act(() => ref.focus())
    fireEvent.click(ref)
    expect(ref).toHaveAttribute('aria-expanded', 'true')
    key('Escape', {}, ref)
    expect(ref).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(ref)
    expect(hideMock).not.toHaveBeenCalled()
    key('Escape', {}, ref)
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('closes the brief\'s open item before an open greeting card, then the dropdown', () => {
    vi.useFakeTimers()
    render(<App />)
    const ref = document.querySelector<HTMLElement>('.bf-text .bf-ref')!
    fireEvent.click(ref)
    fireEvent.mouseEnter(screen.getAllByRole('term')[0])
    act(() => { vi.advanceTimersByTime(900) })
    expect(document.querySelector('.greet .dict:not([hidden])')).not.toBeNull()
    key('Escape', {}, ref)
    expect(ref).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector('.greet .dict:not([hidden])')).not.toBeNull()
    key('Escape', {}, ref)
    expect(document.querySelector('.greet .dict:not([hidden])')).toBeNull()
    expect(hideMock).not.toHaveBeenCalled()
    key('Escape', {}, ref)
    expect(hideMock).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('keeps every lane and the brief in "Your day" whatever the filters and project the full app shows', () => {
    // The full app's board, filtered down to nothing; "Your day" has the unfiltered one.
    const none = () => ({ next: [], progress: [], done: [] })
    const filtered = { ...board, cells: { bugs: none(), work: none(), reviews: none() } }
    state = { kind: 'ready', board: filtered, notice: null }
    settings = { ...EXPANDED, filters: ['bugs'], filterProjectId: 'P_kite' }
    const { container, rerender } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    rerender(<App />)
    expect(screen.getByRole('region', { name: 'Brief' })).toBeInTheDocument()
    const lanes = within(container.querySelector('.yd-lanes') as HTMLElement)
    for (const lane of ['next', 'progress', 'done'] as const) {
      for (const card of pickLane(board, lane).cards) expect(lanes.getAllByText(card.item.title).length).toBeGreaterThan(0)
    }
  })

  describe('a manual refresh and the brief', () => {
    const none = () => ({ next: [], progress: [], done: [] })
    const emptied = { ...board, cells: { bugs: none(), work: none(), reviews: none() } }
    const briefNow = () => screen.getByRole('region', { name: 'Brief' }).textContent
    /** Click Refresh, let it settle with `outcome`, then a later board (the timer's) arrives. */
    async function refreshThenTimerBoard(outcome: () => Promise<'ok' | 'failed' | 'paused'>) {
      refreshNowMock.mockImplementationOnce(outcome as never)
      const { rerender } = render(<App />)
      const before = briefNow()
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      await waitFor(() => expect(screen.getByRole('button', { name: /^Refresh/ })).not.toHaveAttribute('aria-busy'))
      await act(async () => {})
      yourDay = emptied
      state = { kind: 'ready', board: emptied, notice: null }
      rerender(<App />)
      return before
    }

    it('rewrites the brief from the board a landed refresh brings', async () => {
      refreshNowMock.mockImplementationOnce(async () => {
        yourDay = emptied
        state = { kind: 'ready', board: emptied, notice: null }
        return 'ok'
      })
      const { rerender } = render(<App />)
      const before = briefNow()
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      await screen.findByRole('button', { name: 'Up to date' })
      rerender(<App />)
      expect(briefNow()).not.toBe(before)
    })

    it('leaves the brief alone when the refresh failed and a timer board comes later', async () => {
      const before = await refreshThenTimerBoard(async () => 'failed')
      expect(briefNow()).toBe(before)
    })

    it('leaves the brief alone when the refresh threw and a timer board comes later', async () => {
      const before = await refreshThenTimerBoard(async () => { throw new Error('network') })
      expect(briefNow()).toBe(before)
    })
  })

  it('shows the brief only collapsed', () => {
    const { rerender } = render(<App />)
    expect(screen.getByRole('region', { name: 'Brief' })).toBeInTheDocument()
    settings = EXPANDED
    rerender(<App />)
    expect(screen.queryByRole('region', { name: 'Brief' })).toBeNull()
  })

  it('closes the dropdown with Esc on today, as before', () => {
    render(<App />)
    key('Escape')
    expect(selectMock).not.toHaveBeenCalled()
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('steps a day with the arrows and with [ and ], but not while typing or with a modifier', () => {
    settings = EXPANDED
    render(<App />)
    key('ArrowLeft')
    key('ArrowRight')
    key('[')
    key(']')
    expect(stepMock.mock.calls).toEqual([[-1], [1], [-1], [1]])
    const input = document.createElement('input')
    document.body.appendChild(input)
    key('ArrowLeft', {}, input)
    key('ArrowLeft', { metaKey: true })
    expect(stepMock).toHaveBeenCalledTimes(4)
    input.remove()
  })

  it('leaves the arrows to the table when it scrolls sideways', () => {
    settings = { ...EXPANDED, view: 'table' }
    render(<App />)
    const cell = document.querySelector('.tw-wrap .tl') as HTMLElement
    const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    cell.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(stepMock).not.toHaveBeenCalled()
    // [ and ] still step from there.
    key(']', {}, cell)
    expect(stepMock).toHaveBeenCalledWith(1)
  })

  it('leaves the arrows and E to the command bar', () => {
    settings = EXPANDED
    render(<App />)
    const viewToken = within(screen.getByRole('group', { name: 'Board or table' })).getByRole('button', { name: 'Board' })
    viewToken.focus()
    key('ArrowLeft', {}, viewToken)
    key('e', {}, viewToken)
    expect(stepMock).not.toHaveBeenCalled()
    expect(setSettingsMock).not.toHaveBeenCalled()
  })
})


describe('every key in the shortcut list', () => {
  const bar = () => screen.getByRole('combobox', { name: 'Filter or jump to' })
  const cards = () => [...document.querySelectorAll<HTMLElement>('.board [data-card]')]
  const saved = { id: 'v1', name: 'Release prep', view: 'table' as const, project: null, filters: ['bugs' as const] }
  /** What pressing each listed key does, seen from outside: a key added to the list without a case here fails. */
  const PRESS: Record<string, () => void> = {
    '⌘K': () => {
      render(<App />)
      key('k', { metaKey: true })
      expect(bar()).toHaveFocus()
    },
    '/': () => {
      render(<App />)
      key('/')
      expect(bar()).toHaveFocus()
    },
    J: () => {
      render(<App />)
      key('j')
      expect(cards()[0]).toHaveFocus()
      key('j')
      expect(cards()[1]).toHaveFocus()
    },
    K: () => {
      render(<App />)
      key('j')
      key('j')
      key('k')
      expect(cards()[0]).toHaveFocus()
    },
    '[': () => {
      render(<App />)
      key('[')
      expect(stepMock).toHaveBeenLastCalledWith(-1)
    },
    ']': () => {
      render(<App />)
      key(']')
      expect(stepMock).toHaveBeenLastCalledWith(1)
    },
    E: () => {
      render(<App />)
      key('e')
      expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, expanded: false })
    },
    '⌘1': () => {
      settings = { ...EXPANDED, view: 'table' }
      render(<App />)
      key('1', { code: 'Digit1', metaKey: true })
      expect(setSettingsMock).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'board' }))
    },
    '⌘2': () => {
      render(<App />)
      key('2', { code: 'Digit2', metaKey: true })
      expect(setSettingsMock).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'table' }))
    },
    '⌘−': () => {
      render(<App />)
      key('-', { code: 'Minus', metaKey: true })
      expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, cardSize: 'small' })
    },
    '⌘=': () => {
      render(<App />)
      key('=', { code: 'Equal', metaKey: true })
      expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, cardSize: 'large' })
    },
    '⌥1–9': () => {
      settings = { ...EXPANDED, savedViews: [saved] }
      render(<App />)
      key('¡', { code: 'Digit1', altKey: true })
      expect(setSettingsMock).toHaveBeenLastCalledWith(expect.objectContaining({ appliedViewId: 'v1', view: 'table' }))
    },
    Esc: () => {
      render(<App />)
      key('Escape')
      expect(hideMock).toHaveBeenCalledTimes(1)
    },
    '⌘Q': () => {
      render(<App />)
      key('q', { metaKey: true })
      expect(calls('app_quit')).toHaveLength(1)
    },
    '⌘R': () => {
      render(<App />)
      // The webview would reload the page otherwise.
      expect(key('r', { metaKey: true })).toBe(false)
      expect(refreshNowMock).toHaveBeenCalledTimes(1)
    },
  }

  it.each(SHORTCUTS.flatMap((s) => s.keys.map((k) => [k, s.what] as const)))('%s: %s', (k) => {
    settings = EXPANDED
    expect(PRESS[k], `no case for ${k}`).toBeDefined()
    PRESS[k]()
  })
})
