import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { board } from '../preview/fixtures'
import type { ViewState } from '../state/viewState'
import { DEFAULT_SETTINGS, type Settings } from '../state/settings'
import type { BoardNews } from '../rules/changed'
import type { Browse } from '../state/useMyWork'
import type { ProjectMeta } from '../domain/types'
import { browseBounds } from '../rules/browse'
import { SHORTCUTS } from './shortcuts'
import { pickColumns } from '../rules/today'
import { today, weekData } from '../preview/fixtures'

const invokeMock = vi.fn(async (..._a: unknown[]) => undefined)
const hideMock = vi.fn(async () => undefined)
let state: ViewState = { kind: 'ready', board, notice: null }
let yourDay: typeof board | null = board
let news: BoardNews | null = null
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ hide: hideMock, onResized: async () => () => {} }),
}))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}) }))
const signOutMock = vi.fn(async () => {})
const refreshMock = vi.fn()
const refreshNowMock = vi.fn(async () => 'ok' as const)
let settings: Settings = DEFAULT_SETTINGS
const setSettingsMock = vi.fn((s: Settings) => { settings = s })
/** As the hook does it: on top of the settings as they are now, whatever the last render showed. */
const updateSettings = (patch: Partial<Settings> | ((now: Settings) => Partial<Settings>)) =>
  setSettingsMock({ ...settings, ...(typeof patch === 'function' ? patch(settings) : patch) })
const selectMock = vi.fn()
const stepMock = vi.fn()
let browse: Browse
let projects: ProjectMeta[] = []
const weekLoadMock = vi.fn()
let weekItems: typeof weekData.items = []
let fetching = false
vi.mock('./signin/SignIn', () => ({
  SignIn: ({ onSignedIn }: { onSignedIn(): void }) => <button type="button" onClick={onSignedIn}>Signed in</button>,
}))
const historyLoadMock = vi.fn()
const historyHookMock = vi.fn()
const HISTORY: import('../domain/types').MetricsHistory = {
  since: '2026-11-16', fetchedAt: '2026-12-16T03:00:00Z', merged: [], closedIssues: [], requests: [], openPulls: [],
  truncated: { merged: false, issues: false, requests: false, waiting: false, open: false },
}
vi.mock('../state/useMetricsHistory', () => ({
  useMetricsHistory: (...a: unknown[]) => { historyHookMock(...a); return { data: HISTORY, loading: false, failed: false, load: historyLoadMock } },
}))
// One object until the items change, as the hook's own memo gives.
let lastWeek: { items: typeof weekItems; reviews: never[]; projects: never[]; board: typeof board } | null = null
const weekOnce = () => {
  if (lastWeek?.items !== weekItems) lastWeek = { items: weekItems, reviews: [], projects: [], board }
  return lastWeek
}
vi.mock('../state/useMyWork', () => ({
  useMyWork: () => ({
    state, refresh: refreshMock, refreshNow: refreshNowMock, lastUpdated: null, settings, setSettings: setSettingsMock, updateSettings,
    signOut: signOutMock, projects, viewer: 'jo-park', browse, goTo: [], name: 'Rowan', yourDay, news,
    week: { data: weekOnce(), loading: false, failed: false, load: weekLoadMock },
    fetching, weekRule: { start: settings.weekStart, weekends: settings.showWeekends },
  }),
}))

const { default: App } = await import('./App')

/** The board without its first work card, as the refresh before had it. */
const before = { ...board, cells: { ...board.cells, work: { ...board.cells.work, next: board.cells.work.next.slice(1) } } }
const EXPANDED: Settings = { ...DEFAULT_SETTINGS, expanded: true }
const key = (k: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key: k, ...init })
const calls = (cmd: string) => invokeMock.mock.calls.filter(([c]) => c === cmd)
/** Expanded, Settings sits in the gear's menu. */
const openSettings = () => {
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
  weekItems = []
  fetching = false
  weekLoadMock.mockClear()
  selectMock.mockClear()
  stepMock.mockClear()
  browse = {
    day: null, loading: false, failed: false, retry: vi.fn(), bounds: browseBounds(board.mode, new Date(2026, 11, 16, 10)),
    select: selectMock, step: stepMock,
  }
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})

describe('two settings changed before the next render', () => {
  it('keeps both', () => {
    settings = EXPANDED
    render(<App />)
    // The mock never re-renders, so the second change is made from the first one's screen.
    key('=', { metaKey: true })
    fireEvent.click(screen.getByRole('button', { name: 'Keep open' }))
    expect(settings).toEqual({ ...EXPANDED, cardSize: 'large', pinned: true })
  })
})

describe('Flow while GitHub rate-limits', () => {
  it('is told of the pause, and of its end', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'rate_limited', until: '2026-12-16T05:00:00Z' } }
    const { rerender } = render(<App />)
    expect(historyHookMock.mock.lastCall?.[2]).toBe(true)
    state = { kind: 'ready', board, notice: null }
    rerender(<App />)
    expect(historyHookMock.mock.lastCall?.[2]).toBe(false)
  })
})

describe('the collapsed dropdown', () => {
  it('opens on the mini board, not the full board, with the brand and no greeting', () => {
    render(<App />)
    expect(document.querySelector('.yd')).not.toBeNull()
    expect(document.querySelector('.yd-h .yd-brand')).toHaveTextContent(/^Dayline$/)
    expect(document.querySelectorAll('.yd .yd-col')).toHaveLength(3)
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('asks the window for the collapsed width, 540, room for three columns, and the laid-out height', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => 312)
    try {
      render(<App />)
      await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_size', { width: 540, height: 312, resizable: false }))
    } finally {
      height.mockRestore()
    }
  })

  it('asks for more height when a notice appears, and only when the height changes', async () => {
    // jsdom lays nothing out: the page is 300pt tall, and a notice line adds 28.
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) { return this.querySelector('.yd-notice') ? 328 : 300 })
    try {
      const { rerender } = render(<App />)
      await waitFor(() => expect(calls('dropdown_set_size').slice(-1)[0]?.[1]).toMatchObject({ height: 300 }))
      const asked = calls('dropdown_set_size').length
      state = { kind: 'ready', board, notice: { kind: 'offline', since: '2026-12-16T03:00:00Z' } }
      rerender(<App />)
      await waitFor(() => expect(calls('dropdown_set_size').slice(-1)[0]?.[1]).toMatchObject({ height: 328 }))
      expect(calls('dropdown_set_size')).toHaveLength(asked + 1)
    } finally {
      height.mockRestore()
      vi.unstubAllGlobals()
      vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    }
  })

  it('is not resizable, and collapsing keeps the remembered expanded size', async () => {
    settings = { ...DEFAULT_SETTINGS, expanded: true, expandedSize: { w: 1300, h: 860 } }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, expandedSize: { w: 1300, h: 860 } })
    invokeMock.mockClear()
    render(<App />)
    await waitFor(() => expect(calls('dropdown_set_size').length).toBeGreaterThan(0))
    for (const [, args] of calls('dropdown_set_size')) expect(args).toMatchObject({ width: 540, resizable: false })
  })

  it('expands from the header icon and remembers it; there is no pin', () => {
    const { rerender } = render(<App />)
    expect(screen.queryByRole('button', { name: 'Keep open' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open the board (E)' }))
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

  it('has no Refresh and no Settings: both live in the expanded view', () => {
    render(<App />)
    expect(screen.queryByRole('button', { name: /Refresh|Settings/ })).toBeNull()
  })

  it('still refreshes with ⌘R, through the same full refresh, and draws the line under the header meanwhile', async () => {
    let land = (_: 'ok') => {}
    refreshNowMock.mockImplementationOnce(() => new Promise((r) => { land = r }))
    render(<App />)
    const line = () => document.querySelector('.yd-h > .rf-line')!
    expect(line()).toHaveClass('idle')
    key('r', { metaKey: true })
    expect(refreshNowMock).toHaveBeenCalledTimes(1)
    expect(line()).toHaveClass('busy')
    await act(async () => land('ok'))
    expect(line()).toHaveClass('done')
  })

  it('streaks the line under the header while a fetch nobody asked for runs (a show, the timer)', () => {
    fetching = true
    render(<App />)
    expect(document.querySelector('.yd-h > .rf-line')).toHaveClass('busy')
  })

  it("fills Done with today's finished work, and asks the fetch to reach back to Monday for the week's count", () => {
    // The sample week's own day: Wednesday 16 December, with work finished that morning.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(today)
    try {
      weekItems = weekData.items
      render(<App />)
      expect(weekLoadMock).toHaveBeenCalled()
      const done = document.querySelector('.yd-col[data-col=done]')!
      expect(done.querySelectorAll('[data-row]').length).toBeGreaterThan(0)
      expect(done.querySelector('.yd-more')).toHaveTextContent(/^\d+ this week$/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows three columns of skeleton cards until the first board is ready', () => {
    state = { kind: 'loading' }
    const { container } = render(<App />)
    expect(screen.getByRole('status', { name: 'Loading your work' })).toBeInTheDocument()
    expect(container.querySelectorAll('.yd .yd-col .sk-mini').length).toBeGreaterThanOrEqual(3)
    expect(screen.queryByText(/Loading your work\./)).toBeNull()
    expect(screen.getByRole('button', { name: 'Open the board (E)' })).toBeInTheDocument()
  })

  it('opens the board from the week\'s count under Done too', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(today)
    try {
      weekItems = weekData.items
      render(<App />)
      fireEvent.click(screen.getByRole('button', { name: /^\d+ this week$/ }))
      expect(setSettingsMock).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, expanded: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('signs in again from the collapsed notice line when GitHub refused the token, and says if that fails', async () => {
    state = { kind: 'ready', board, notice: { kind: 'auth' } }
    signOutMock.mockRejectedValueOnce(new Error('keychain'))
    render(<App />)
    fireEvent.click(within(document.querySelector('.yd-notice') as HTMLElement).getByRole('button', { name: 'Sign in' }))
    expect(signOutMock).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not sign out. Try again.')
  })

  it('shows the notice on one line under the header', () => {
    state = { kind: 'ready', board, notice: { kind: 'offline', since: '2026-12-16T03:00:00Z' } }
    render(<App />)
    expect(document.querySelector('.yd .yd-notice')).toHaveTextContent('Offline, showing data from 10:00')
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
  it('shows the brand in both sizes: alone in the collapsed header, beside the greeting expanded', () => {
    settings = DEFAULT_SETTINGS
    const { container, unmount } = render(<App />)
    expect(container.querySelector('.yd .yd-brand')).toHaveTextContent('Dayline')
    expect(container.querySelector('.brand')).toBeNull()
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

  it('sets the theme in Settings only: the header has no theme button', () => {
    render(<App />)
    expect(screen.queryByRole('button', { name: /^Theme/ })).toBeNull()
    openSettings()
    fireEvent.click(screen.getByRole('radio', { name: 'Night shift' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }))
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

  it('leaves settings with Esc wherever focus is in it, never closing the dropdown', () => {
    for (const pick of [
      () => screen.getByRole('button', { name: 'Back to board' }),
      () => screen.getAllByRole('switch')[0],
      () => screen.getAllByRole('radio')[0],
      () => screen.getAllByRole('spinbutton')[0],
    ]) {
      hideMock.mockClear()
      const { unmount } = render(<App />)
      openSettings()
      const target = pick()
      target.focus()
      key('Escape', {}, target)
      expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
      expect(hideMock).not.toHaveBeenCalled()
      unmount()
    }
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

  it('quits from the bottom of settings; neither the header nor the footer offers a quit', () => {
    render(<App />)
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent('Quit')
    expect(screen.queryByRole('button', { name: /Quit/ })).toBeNull()
    openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Quit Dayline' }))
    expect(calls('app_quit')).toHaveLength(1)
  })
})

describe('the command bar', () => {
  it('keeps its tokens in settings, the last used ones for the next launch', () => {
    settings = EXPANDED
    render(<App />)
    const bar = screen.getByRole('combobox', { name: 'Filter or jump to' })
    fireEvent.change(bar, { target: { value: 'bugs only' } })
    fireEvent.keyDown(bar, { key: 'Enter' })
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, filters: ['mine', 'bugs'] })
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
    projects = [{
      id: 'P_app', number: 1, title: 'Acme App', owner: 'acme', url: '', colorIndex: 0, statusFields: [], iteration: null,
      size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
    }]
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
    fireEvent.click(screen.getByRole('button', { name: 'Release prep, saved view' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }))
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
    // The applied view's own menu, at the top of its panel.
    fireEvent.click(screen.getByRole('button', { name: 'Release prep, saved view' }))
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
    // ⌥1 and ⌥2 apply the first and second views.
    fireEvent.keyDown(document.body, { key: '¡', code: 'Digit1', altKey: true })
    expect(setSettingsMock.mock.lastCall![0]).toMatchObject({ cardSize: 'large', appliedViewId: 'v1' })
    fireEvent.keyDown(document.body, { key: '™', code: 'Digit2', altKey: true })
    expect(setSettingsMock.mock.lastCall![0]).toMatchObject({ cardSize: 'medium', appliedViewId: 'v2' })
  })

  it('marks the applied view edited when only the card size changed', () => {
    const v = { id: 'v1', name: 'Release prep', view: 'board' as const, project: null, filters: ['mine' as const], size: 'medium' as const }
    settings = { ...EXPANDED, savedViews: [v], appliedViewId: 'v1', cardSize: 'large' }
    render(<App />)
    expect(screen.getByRole('button', { name: 'Release prep, saved view' }).querySelector('.svc-dot')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Release prep, saved view' }))
    expect(within(screen.getByRole('dialog')).getByText('Edited')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }))
    expect(setSettingsMock.mock.lastCall![0].savedViews).toEqual([{ ...v, size: 'large' }])
  })
})

describe('details in the expanded view', () => {
  it('opens a board card in place on a click, a table row under it; no popover, and neither leaves the app', async () => {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    vi.mocked(openUrl).mockClear()
    settings = EXPANDED
    const { unmount } = render(<App />)
    const first = document.querySelector<HTMLElement>('.board [data-card]')!
    fireEvent.click(first)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(first).toHaveAttribute('aria-expanded', 'true')
    expect(first.closest('article')!.querySelector('[role=region]')).toHaveAccessibleName(/^Details of #/)
    unmount()
    settings = { ...EXPANDED, view: 'table' }
    render(<App />)
    const row = document.querySelector<HTMLElement>('.tw tr.row')!
    fireEvent.click(row.querySelector('td:last-child')!)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('region', { name: /^Details of #/ })).toBeInTheDocument()
    expect(openUrl).not.toHaveBeenCalled()
    // Open on GitHub, there, is the way out.
    fireEvent.click(within(screen.getByRole('region', { name: /^Details of #/ })).getByRole('button', { name: 'Open on GitHub' }))
    expect(openUrl).toHaveBeenCalledTimes(1)
  })

  it('on a past day, Esc folds an open card first, and only then goes back to today', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = EXPANDED
    render(<App />)
    const first = document.querySelector<HTMLElement>('.board [data-card]')!
    fireEvent.click(first)
    key('Escape')
    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(selectMock).not.toHaveBeenCalledWith(null)
    key('Escape')
    expect(selectMock).toHaveBeenCalledWith(null)
  })

  it('on a past day, Esc folds an open table row first too', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = { ...EXPANDED, view: 'table' }
    render(<App />)
    fireEvent.click(document.querySelector<HTMLElement>('.tw tr.row')!.querySelector('td:last-child')!)
    expect(screen.getByRole('region', { name: /^Details of #/ })).toBeInTheDocument()
    key('Escape')
    expect(screen.queryByRole('region', { name: /^Details of #/ })).toBeNull()
    expect(selectMock).not.toHaveBeenCalledWith(null)
    key('Escape')
    expect(selectMock).toHaveBeenCalledWith(null)
  })
})

describe('GitHub filters in the command bar', () => {
  it('keeps a typed qualifier in settings, so it is there at the next launch', () => {
    settings = EXPANDED
    render(<App />)
    const box = screen.getByRole('combobox', { name: 'Filter or jump to' })
    fireEvent.change(box, { target: { value: 'label:needs-design' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(setSettingsMock).toHaveBeenLastCalledWith(expect.objectContaining({ query: ['label:needs-design'] }))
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
    expect(within(app.querySelector('.app-ft') as HTMLElement).getByRole('button', { name: 'Sync' })).toBeInTheDocument()
  })

  it('says offline once, beside Refresh, pushing nothing down', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'offline', since: '2026-12-16T03:20:00Z' } }
    const { container } = render(<App />)
    expect(container.querySelector('main.app > .notice')).toBeNull()
    expect(screen.getAllByText(/^Offline/)).toHaveLength(1)
    expect(container.querySelector('.app-ft .ft-note')).toHaveTextContent('Offline · data from 10:20')
  })

  it('shows the rate limit on Refresh itself, and nowhere above the board', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } }
    const { container } = render(<App />)
    expect(container.querySelector('main.app > .notice')).toBeNull()
    expect(container.querySelector('.app-ft [data-anchor=refresh]')).toHaveTextContent('Rate limited until 14:05')
  })

  it('runs a full refresh from the footer button, and says up to date once it lands', async () => {
    settings = EXPANDED
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Sync' }))
    expect(refreshNowMock).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: 'Up to date' })).toBeInTheDocument()
  })

  it('answers ⌘R while rate-limited: nothing is fetched, and the pause is announced', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } }
    const { container } = render(<App />)
    expect(key('r', { metaKey: true })).toBe(false)
    expect(refreshNowMock).not.toHaveBeenCalled()
    expect(container.querySelector('.app-ft [aria-live="polite"]')).toHaveTextContent(/^Sync paused until/)
  })

  it('offers Sign in again in the dropdown when the token was refused', () => {
    settings = DEFAULT_SETTINGS
    state = { kind: 'error', message: 'GitHub refused the token.', canRetry: false }
    render(<App />)
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sync' })).toBeNull()
  })

  it('holds the button while rate-limited, asking for nothing', () => {
    settings = EXPANDED
    state = { kind: 'ready', board, notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Sync paused until/ }))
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

  it('has no footer in the dropdown: nothing below the columns', () => {
    render(<App />)
    expect(document.querySelector('.yd footer, .app-ft')).toBeNull()
  })
})

describe('the dropdown window', () => {
  it('closes with Esc', () => {
    render(<App />)
    key('Escape')
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('closes with Esc when pinned too', () => {
    settings = { ...EXPANDED, pinned: true }
    render(<App />)
    key('Escape')
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('quits with Cmd+Q, but not with another modifier too; the dropdown has no Quit button', () => {
    render(<App />)
    expect(screen.queryByRole('button', { name: /Quit/ })).toBeNull()
    key('q', { metaKey: true })
    expect(calls('app_quit')).toHaveLength(1)
    key('Q', { metaKey: true, shiftKey: true })
    key('q', { metaKey: true, altKey: true })
    key('q', { metaKey: true, ctrlKey: true })
    expect(calls('app_quit')).toHaveLength(1)
  })

  it('stays open on blur while signed out, so a token can be made in the browser, and Esc still closes it', async () => {
    state = { kind: 'signed_out' }
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_pinned', { pinned: true }))
    expect(calls('dropdown_set_pinned').some(([, a]) => (a as { pinned: boolean }).pinned === false)).toBe(false)
    key('Escape')
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('never pins the collapsed dropdown, even with pinning saved from the expanded view', async () => {
    settings = { ...DEFAULT_SETTINGS, pinned: true }
    render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_pinned', { pinned: false }))
    expect(calls('dropdown_set_pinned').some(([, a]) => (a as { pinned: boolean }).pinned)).toBe(false)
  })

  it('pins from the expanded header, saves it, and tells the window', async () => {
    settings = EXPANDED
    const { rerender } = render(<App />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('dropdown_set_pinned', { pinned: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep open' }))
    expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, pinned: true })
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
  it('has no day browsing in the collapsed dropdown: no chips, and the arrows step nothing', () => {
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Tue 15, show Tuesday 15 December' })).toBeNull()
    key('ArrowLeft')
    key(']')
    expect(stepMock).not.toHaveBeenCalled()
  })

  it('opens Metrics over the whole window from the footer; Esc brings the board back without hiding', () => {
    settings = EXPANDED
    const { container } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
    expect(container.querySelector('main.metrics')).not.toBeNull()
    for (const sel of ['.app-ft', '.cmd', '.board']) expect(container.querySelector(sel)).toBeNull()
    hideMock.mockClear()
    key('Escape')
    expect(screen.queryByRole('heading', { level: 1, name: 'Flow' })).not.toBeInTheDocument()
    expect(container.querySelector('.app-ft')).not.toBeNull()
    expect(hideMock).not.toHaveBeenCalled()
  })

  it('counts Metrics as of the latest data, not the moment it opened', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 14, 8, 0))
      settings = EXPANDED
      const { rerender } = render(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
      const open = () => screen.getByRole('group', { name: 'Work in progress' }).querySelector('.mt-n')
      expect(open()).toHaveTextContent(/^0$/)
      expect(screen.getByText(/^This week, Mon 14 Dec ·/)).toBeInTheDocument()
      // Two days on, a refresh brings the week's work in while the page is still open.
      vi.setSystemTime(today)
      weekItems = weekData.items
      rerender(<App />)
      expect(open()).toHaveTextContent(/^1$/)
      expect(screen.getByText(/^This week, Mon 14 – Wed 16 Dec ·/)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("reads Metrics' history for the viewer and their week, and only once the page opens", () => {
    settings = { ...EXPANDED, weekStart: 'sunday' }
    historyLoadMock.mockClear()
    render(<App />)
    expect(historyHookMock).toHaveBeenLastCalledWith('jo-park', { start: 'sunday', weekends: settings.showWeekends }, false)
    expect(historyLoadMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
    expect(historyLoadMock).toHaveBeenCalledTimes(1)
  })

  it('⌘R reads the board, and in Metrics its history too, however fresh', () => {
    settings = EXPANDED
    render(<App />)
    const press = () => fireEvent.keyDown(document.body, { key: 'r', metaKey: true })
    historyLoadMock.mockClear()
    press()
    expect(historyLoadMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
    press()
    expect(historyLoadMock).toHaveBeenLastCalledWith(true)
  })

  it('keeps the way Metrics draws the cycle times in settings', () => {
    settings = EXPANDED
    HISTORY.merged = [{ url: 'https://github.com/acme/app/pull/1', repo: 'acme/app', number: 1, title: 'One', createdAt: '2026-12-15T02:00:00Z', mergedAt: '2026-12-15T03:00:00Z' }]
    try {
      const { rerender } = render(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
      expect(screen.getByRole('radio', { name: 'Grid' })).toBeChecked()
      fireEvent.click(screen.getByRole('radio', { name: 'Map' }))
      expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, cycleView: 'map' })
      rerender(<App />)
      expect(screen.getByRole('radio', { name: 'Map' })).toBeChecked()
    } finally {
      HISTORY.merged = []
    }
  })

  it("keeps the sort of Metrics' tables in settings, and shows it again on the way back", async () => {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    settings = EXPANDED
    HISTORY.openPulls = [{
      url: 'https://github.com/acme/app/pull/1', repo: 'acme/app', number: 1, title: 'One', createdAt: '2026-12-15T02:00:00Z',
      additions: 1, deletions: 0, isDraft: false, checks: 'pass', reviewDecision: null, requestedReviewers: [],
    }]
    HISTORY.requests = [{
      url: 'https://github.com/acme/app/pull/2', repo: 'acme/app', number: 2, title: 'Two', author: 'sam-lee', requestedAt: new Date().toISOString(), reviewedAt: null, byName: false, teams: ['acme/platform'],
    }]
    try {
      const { rerender } = render(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
      fireEvent.click(screen.getByRole('button', { name: 'Open #1 One on GitHub' }))
      expect(openUrl).toHaveBeenLastCalledWith('https://github.com/acme/app/pull/1')
      fireEvent.click(screen.getByRole('button', { name: 'Size' }))
      expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, openSort: { column: 'size', dir: 'desc' } })
      rerender(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Author' }))
      expect(setSettingsMock).toHaveBeenLastCalledWith({ ...EXPANDED, openSort: { column: 'size', dir: 'desc' }, reviewSort: { column: 'author', dir: 'asc' } })
      rerender(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Review requests to show: All requests' }))
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^platform/ }))
      expect(setSettingsMock.mock.lastCall![0]).toMatchObject({ reviewFilter: ['acme/platform'], reviewSort: { column: 'author', dir: 'asc' } })
      rerender(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Back to board' }))
      fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
      expect(screen.getByRole('button', { name: 'Review requests to show: platform' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Repositories to count: All repositories' }))
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^acme, \d/ }))
      expect(setSettingsMock.mock.lastCall![0]).toMatchObject({ metricsScope: ['acme/*'], reviewFilter: ['acme/platform'] })
      rerender(<App />)
      expect(screen.getByRole('button', { name: 'Repositories to count: acme' })).toBeInTheDocument()
      expect(screen.getByRole('columnheader', { name: 'Size' })).toHaveAttribute('aria-sort', 'descending')
      expect(screen.getByRole('columnheader', { name: 'Author' })).toHaveAttribute('aria-sort', 'ascending')
    } finally {
      HISTORY.openPulls = []
      HISTORY.requests = []
    }
  })

  it('keeps a past day chosen while Metrics is open', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = EXPANDED
    const { container } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Flow' }))
    key('Escape')
    expect(container.querySelector('.cmd .day-tok')).toHaveTextContent('Tue 15 Dec')
    expect(selectMock).not.toHaveBeenCalledWith(null)
  })

  it('chooses a day from the week bar when expanded', () => {
    settings = EXPANDED
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Mon 14, show Monday 14 December' }))
    expect(selectMock).toHaveBeenCalledWith('2026-12-14')
  })

  it('shows a past day as a chip in the command bar, pushing nothing down; its × goes back to today', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = EXPANDED
    const { container } = render(<App />)
    expect(container.querySelector('.day-bar')).toBeNull()
    const chip = container.querySelector('.cmd .day-tok') as HTMLElement
    expect(chip).toHaveTextContent('Tue 15 Dec')
    fireEvent.click(within(chip).getByRole('button', { name: 'Back to today' }))
    expect(selectMock).toHaveBeenCalledWith(null)
  })

  it('has no day chip on today', () => {
    settings = EXPANDED
    const { container } = render(<App />)
    expect(container.querySelector('.day-tok')).toBeNull()
  })

  it('returns to today with Esc before closing the dropdown', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = EXPANDED
    render(<App />)
    key('Escape')
    expect(selectMock).toHaveBeenCalledWith(null)
    expect(hideMock).not.toHaveBeenCalled()
  })

  it('leaves settings with Esc first, keeping the browsed day', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = EXPANDED
    render(<App />)
    openSettings()
    key('Escape')
    expect(selectMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).not.toBeInTheDocument()
    key('Escape')
    expect(selectMock).toHaveBeenCalledWith(null)
    expect(hideMock).not.toHaveBeenCalled()
  })

  it('with Standup open, Esc closes it, not the dropdown, and E leaves the size alone', () => {
    settings = EXPANDED
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Standup' }))
    key('e', {}, document.activeElement!)
    expect(setSettingsMock).not.toHaveBeenCalled()
    // Esc from anywhere, the focus on the page itself included.
    key('Escape')
    expect(screen.queryByRole('dialog', { name: 'Standup' })).toBeNull()
    expect(hideMock).not.toHaveBeenCalled()
    key('Escape')
    expect(hideMock).toHaveBeenCalledTimes(1)
  })

  it('leaves ⌘⇧S to the command bar while the user types there: Standup stays closed', () => {
    settings = EXPANDED
    render(<App />)
    const bar = screen.getByRole('combobox', { name: 'Filter or jump to' })
    bar.focus()
    key('S', { metaKey: true, shiftKey: true }, bar)
    expect(screen.queryByRole('dialog', { name: 'Standup' })).toBeNull()
    expect(bar).toHaveFocus()
  })

  it('leaves Esc and the arrows to an open Standup: it closes, the day and the dropdown stay', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = EXPANDED
    render(<App />)
    const button = screen.getByRole('button', { name: 'Standup' })
    fireEvent.click(button)
    key('ArrowLeft', {}, document.activeElement!)
    expect(stepMock).not.toHaveBeenCalled()
    key('Escape', {}, document.activeElement!)
    expect(screen.queryByRole('dialog', { name: 'Standup' })).toBeNull()
    expect(button).toHaveFocus()
    expect(selectMock).not.toHaveBeenCalled()
    expect(hideMock).not.toHaveBeenCalled()
  })

  it('leaves Esc to a text field first', () => {
    browse = { ...browse, day: '2026-12-15' }
    settings = EXPANDED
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
    settings = EXPANDED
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

  it('keeps every row in the collapsed dropdown whatever the filters and project the full app shows', () => {
    // The full app's board, filtered down to nothing; the dropdown has the unfiltered one.
    const none = () => ({ next: [], progress: [], done: [] })
    const filtered = { ...board, cells: { bugs: none(), work: none(), reviews: none() } }
    state = { kind: 'ready', board: filtered, notice: null }
    settings = { ...EXPANDED, filters: ['bugs'], filterProjectId: 'P_kite' }
    const { container, rerender } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    rerender(<App />)
    const list = within(container.querySelector('.yd-scroll') as HTMLElement)
    const { next, progress } = pickColumns(board, [], new Date())
    const shown = [...next.cards, ...progress.cards]
    expect(shown.length).toBeGreaterThan(0)
    for (const card of shown) expect(list.getByText(card.title)).toBeInTheDocument()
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
    '⌘⇧S': () => {
      render(<App />)
      key('S', { metaKey: true, shiftKey: true })
      expect(screen.getByRole('dialog', { name: 'Standup' })).toBeInTheDocument()
      expect(weekLoadMock).toHaveBeenCalled()
    },
    '⌘R': () => {
      render(<App />)
      // The webview would reload the page otherwise.
      expect(key('r', { metaKey: true })).toBe(false)
      expect(refreshNowMock).toHaveBeenCalledTimes(1)
    },
    '?': () => {
      render(<App />)
      key('?', { shiftKey: true })
      expect(screen.getByRole('list', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
    },
  }

  it.each(SHORTCUTS.flatMap((s) => s.keys.map((k) => [k, s.what] as const)))('%s: %s', (k) => {
    settings = EXPANDED
    expect(PRESS[k], `no case for ${k}`).toBeDefined()
    PRESS[k]()
  })
})

describe('App: what a refresh changed', () => {
  afterEach(() => { news = null })

  it('is marked in the board and the table alike, and not on a browsed past day', () => {
    settings = EXPANDED
    news = { board: before, id: 'r1', of: 'mine', asked: '' }
    const { container, rerender } = render(<App />)
    expect(container.querySelector('.chg-tag')).toBeNull()
    news = { board, id: 'r2', of: 'mine', asked: '' }
    rerender(<App />)
    expect(container.querySelector(`[data-flip="${board.cells.work.next[0].key}"] .chg-tag`)).toHaveTextContent('New')
    settings = { ...EXPANDED, view: 'table' }
    rerender(<App />)
    expect(container.querySelector('tr .chg-tag')).toHaveTextContent('New')
    browse = { ...browse, day: '2026-12-15' }
    rerender(<App />)
    expect(container.querySelector('.chg-tag')).toBeNull()
  })
})
