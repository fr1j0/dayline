import { invoke } from '@tauri-apps/api/core'
import { clearDescriptions } from '../data/description'
import { clearProjectCache, fetchBoard, fetchMine, projectIdsOf } from '../data/fetchMine'
import { RateLimitError } from '../data/graphql'
import type { ProjectMeta } from '../domain/types'
import { wantsWholeBoard } from '../rules/filters'
import { searchSince } from '../rules/time'
import { cacheBoard, cacheError, cacheSnapshot, clearSignedInData, readCache, type KeptBoard, type Snapshot } from './cache'
import { Notifier } from './notifier'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from './settings'
import { REFRESH_MS } from './syncTimer'
import { clearMetricsHistory } from './useMetricsHistory'

/**
 * The whole board, everyone's items on my projects, is fetched again only this often: it costs several times what my work
 * does, and GitHub allows 5,000 points an hour. Refresh always fetches it.
 */
export const BOARD_REFRESH_MS = 3 * REFRESH_MS
/** A rate-limited refresh retries this long after the reset, so GitHub has reset by then. */
const RESET_MARGIN_MS = 1000

/** How a refresh went: fetched, failed (the offline notice says so), or held back by GitHub's rate limit. */
export type RefreshOutcome = 'ok' | 'failed' | 'paused'
export type UpdateSettings = (patch: Partial<Settings> | ((now: Settings) => Partial<Settings>)) => void

/** What the screen draws from. Replaced, never changed, so a reader can tell a new one by identity. */
export interface SyncState {
  settings: Settings
  snapshot: Snapshot | null
  lastError: Error | null
  /** The whole board's own failure: my work, fetched before it, is still fresh, so this is no refresh error. */
  boardError: Error | null
  /** Null until the token has been looked for. */
  hasToken: boolean | null
  /** A fetch is running, whoever asked for it. */
  loading: boolean
  /** Settings, cache and token presence have loaded. Nothing is fetched before. */
  initialised: boolean
}

/** My work's projects, then those only the whole board has. */
function withProjects(mine: ProjectMeta[], more: ProjectMeta[]): ProjectMeta[] {
  const known = new Set(mine.map((p) => p.id))
  return [...mine, ...more.filter((p) => !known.has(p.id))]
}

/** The last session's whole board shows until a fetch brings it anew. */
const withKept = (snapshot: Snapshot, kept: KeptBoard | null): Snapshot =>
  kept ? { ...snapshot, board: kept.items, boardAt: new Date(kept.at).toISOString(), projects: withProjects(snapshot.projects, kept.projects) } : snapshot

/**
 * Keeps my work in step with GitHub: one fetch at a time, the cache, the rate limit, notifications and the session.
 * Knows nothing of React; `useMyWork` draws from its state.
 */
export class Sync {
  private state: SyncState = {
    settings: DEFAULT_SETTINGS, snapshot: null, lastError: null, boardError: null, hasToken: null, loading: false, initialised: false,
  }
  private listeners = new Set<() => void>()
  private notifier = new Notifier()
  /** Bumped by each sign-out: a fetch started in an older session is dropped when it lands. */
  private session = 0
  /** The refresh under way, which one asked for meanwhile joins; `dirty` has it fetch once more. */
  private running: Promise<RefreshOutcome> | null = null
  private dirty = false
  /** The earliest day asked for this session: every fetch reaches back to it, so it is fetched once. */
  private reachBack: string | null = null
  /** Rate-limited until then (ms): nothing is fetched before it, and a retry is set for it. */
  private limitedUntil: number | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  /** The last good whole board: when, for which projects and how far back, and the projects only it brought. */
  private boardFetch: { at: number; key: string; projects: ProjectMeta[] } | null = null
  /** When the last fetch finished (ms), good or not. */
  lastFinished: number | null = null
  /** When the last fetch finished (ms) if it was good; null after a failed one. */
  lastGood: number | null = null

  getState = (): SyncState => this.state
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private set(patch: Partial<SyncState>): void {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  /** Stops the retry a rate limit has set. */
  dispose = (): void => {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  /** Every refresh: manual, the timer, a show, a settings change. None fetches while rate-limited. */
  refresh = (): void => { void this.run() }

  /**
   * The user asked: a full refresh, project fields included (past their 30-minute cache), never held back by the focus
   * floor. It says how it went, for the button.
   */
  refreshNow = (): Promise<RefreshOutcome> => {
    clearProjectCache()
    this.boardFetch = null
    return this.run()
  }

  /** Has every later fetch cover `day`; false when they already do. */
  reachBackTo = (day: string): boolean => {
    if (this.reachBack !== null && this.reachBack <= day) return false
    this.reachBack = day
    return true
  }

  setSettings = (s: Settings): void => {
    const prev = this.state.settings
    const queryChanged = JSON.stringify(prev.mine) !== JSON.stringify(s.mine) || prev.doneWindowDays !== s.doneWindowDays
    this.set({ settings: s })
    void saveSettings(s).catch(() => console.warn('Could not save settings'))
    // Taking Mine away, or expanding with it away, shows the whole board: fetched now, when the last fetch did not
    // bring it, or brought it a while ago.
    const needsWhole = wantsWholeBoard(s.filters) && s.expanded && !(this.state.snapshot?.board && this.boardFresh())
    if (queryChanged || needsWhole) this.refresh()
  }
  /** Changes some settings, on top of what they are now rather than what the last render showed. */
  updateSettings: UpdateSettings = (patch) => {
    const now = this.state.settings
    this.setSettings({ ...now, ...(typeof patch === 'function' ? patch(now) : patch) })
  }

  /** The user opened Dayline: the board tells them what a notification was waiting to. */
  opened = (): void => this.notifier.seen(this.state.settings)

  signOut = async (): Promise<void> => {
    clearDescriptions()
    this.session += 1
    await clearSignedInData()
    clearProjectCache()
    clearMetricsHistory()
    this.limitedUntil = null
    this.dispose()
    this.notifier.forget()
    this.reachBack = null
    this.boardFetch = null
    this.set({ snapshot: null, lastError: null, boardError: null, hasToken: false })
  }

  /** Half a tick early: the tick that is due counts from the end of the last fetch. */
  private boardFresh = () => this.boardFetch !== null && Date.now() - this.boardFetch.at < BOARD_REFRESH_MS - REFRESH_MS / 2

  private limited = () => this.limitedUntil !== null && Date.now() < this.limitedUntil
  /** Whether the session running now still does, for what takes a while. */
  private liveSession(): () => boolean {
    const started = this.session
    return () => this.session === started
  }

  private backOff(e: RateLimitError): void {
    const until = Date.parse(e.resetAt)
    this.limitedUntil = until
    this.dispose()
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.refresh() }, until - Date.now() + RESET_MARGIN_MS)
  }

  /** One asked for while another runs joins it: the running one fetches once more, and both learn how that went. */
  private run(): Promise<RefreshOutcome> {
    if (this.state.initialised && this.limited()) return Promise.resolve('paused')
    if (this.running) {
      this.dirty = true
      return this.running
    }
    this.set({ loading: true })
    const going = this.fetchUntilClean().finally(() => {
      this.running = null
      this.set({ loading: false })
    })
    this.running = going
    return going
  }

  private async fetchUntilClean(): Promise<RefreshOutcome> {
    let outcome: RefreshOutcome = 'failed'
    if (!this.state.initialised && !(await this.init())) return outcome
    while (!this.limited()) {
      this.dirty = false
      const live = this.liveSession()
      try {
        await this.fetchOnce(live)
        this.limitedUntil = null
        this.lastGood = Date.now()
        outcome = 'ok'
      } catch (e) {
        this.lastGood = null
        outcome = e instanceof RateLimitError ? 'paused' : 'failed'
        if (live()) await this.recordError(e, live)
      }
      // Signed out while it ran: the project fields it kept belong to the old account.
      if (!live()) clearProjectCache()
      this.lastFinished = Date.now()
      if (!this.dirty) break
    }
    return outcome
  }

  /** Initial load of settings, cache and token presence. Fetching waits for it. */
  private async init(): Promise<boolean> {
    const live = this.liveSession()
    try {
      const [settings, { snapshot, board, error }, hasToken] = await Promise.all([loadSettings(), readCache(), invoke<boolean>('token_exists')])
      // Signed out meanwhile: what was read belongs to the old account, and the sign-out already set the rest.
      if (live()) {
        this.boardFetch = board
        this.set({ settings, snapshot: snapshot && withKept(snapshot, board), lastError: error, hasToken, initialised: true })
        // A rate limit from the last session still holds until it resets.
        if (error instanceof RateLimitError && Date.parse(error.resetAt) > Date.now()) this.backOff(error)
      } else this.set({ settings, initialised: true })
      return true
    } catch (e) {
      if (live()) this.set({ hasToken: true, lastError: e instanceof Error ? e : new Error('Could not load Dayline') })
      return false
    }
  }

  private async fetchOnce(live: () => boolean): Promise<void> {
    const token = await invoke<string | null>('token_get')
    if (!live()) return
    if (token === null) {
      this.set({ hasToken: false, snapshot: null })
      return
    }
    const now = new Date()
    const { settings: s, snapshot: before } = this.state
    this.set({ hasToken: true })
    const doneSince = searchSince(before?.projects ?? [], now, s.doneWindowDays)
    const since = this.reachBack && this.reachBack < doneSince ? this.reachBack : doneSince
    const result = await fetchMine(token, s.mine, since)
    // Signed out meanwhile: nothing of it is shown, cached or taken as a baseline.
    if (!live()) return
    // The whole board fetched last time stays on show, its projects too, until a fetch brings it anew.
    const board = this.state.snapshot?.board ?? null
    const next: Snapshot = {
      ...result, projects: board ? withProjects(result.projects, this.boardFetch?.projects ?? []) : result.projects,
      fetchedAt: now.toISOString(), since, board,
    }
    this.set({ snapshot: next, lastError: null })
    this.notifier.fetched(next, s, now, live)
    try {
      await cacheSnapshot(live, next)
    } catch {
      // The fresh result stays in memory; a failed write is not a refresh error.
      console.warn('Could not write the cache')
    }
    await this.fetchWholeBoard(token, next, result.projects, since, live)
  }

  /**
   * After my work, while the expanded board shows the whole board: every item of my projects, many pages for a large
   * one. The collapsed dropdown is my work alone, so it never asks GitHub for this.
   */
  private async fetchWholeBoard(token: string, mine: Snapshot, myProjects: ProjectMeta[], since: string, live: () => boolean): Promise<void> {
    const { settings } = this.state
    if (!wantsWholeBoard(settings.filters) || !settings.expanded) return
    const ids = projectIdsOf(mine.items, mine.reviews)
    const key = JSON.stringify([[...ids].sort(), since])
    if (mine.board && this.boardFetch?.key === key && this.boardFresh()) return
    let whole: Awaited<ReturnType<typeof fetchBoard>>
    try {
      whole = await fetchBoard(token, ids, since, mine.viewer)
    } catch (e) {
      // A rate limit pauses every refresh, as for my work; anything else fails the whole board alone.
      if (e instanceof RateLimitError) throw e
      if (live()) this.set({ boardError: e instanceof Error ? e : new Error('Could not load the whole board') })
      return
    }
    if (!live() || this.state.snapshot !== mine) return
    const kept: KeptBoard = { viewer: mine.viewer, items: whole.items, projects: whole.projects, at: Date.now(), key }
    this.boardFetch = kept
    this.set({ boardError: null, snapshot: withKept({ ...mine, projects: myProjects }, kept) })
    await cacheBoard(live, kept).catch(() => console.warn('Could not keep the whole board'))
  }

  /** Offline mode: the last good snapshot stays, only the error is recorded. */
  private async recordError(e: unknown, live: () => boolean): Promise<void> {
    const error = e instanceof Error ? e : new Error('Refresh failed')
    this.set({ lastError: error })
    if (error instanceof RateLimitError) this.backOff(error)
    try {
      await cacheError(live, error)
    } catch {
      console.warn('Could not write the cache')
    }
  }
}
