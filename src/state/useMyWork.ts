import { clearDescriptions } from '../data/description'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { load } from '@tauri-apps/plugin-store'
import { clearProjectCache, fetchBoard, fetchMine, projectIdsOf } from '../data/fetchMine'
import { GithubError, RateLimitError, TokenScopeError } from '../data/graphql'
import type { Board, ProjectMeta, ReviewItem, WeekRule, WorkItem } from '../domain/types'
import { diffForNotifications, type AppNotification } from '../notify/diff'
import { buildBoard } from '../rules/board'
import { filterBoard, hiddenCounts, wantsWholeBoard, withKnownProject } from '../rules/filters'
import { firstName } from '../rules/greeting'
import { browseBounds, canBrowse, needsReachBack, stepDay, type BrowseBounds } from '../rules/browse'
import { recapStart, type RecapData } from '../rules/recap'
import { searchSince } from '../rules/time'
import { clearMetricsHistory } from './useMetricsHistory'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from './settings'
import { deriveViewState, type ViewState } from './viewState'

/** The sync timer's tick. While the window is open, every tick syncs. */
export const REFRESH_MS = 300_000
/** The Rust side's own tick, as often: macOS 13 pauses a hidden page's timers, and this wakes it. */
export const SYNC_BEAT = 'sync-beat'
/** Sent every other second for a while after a beat: a hidden page sleeps again within seconds, its sync half done. */
export const STAY_AWAKE = 'stay-awake'
/** A tick this soon after another is the same one, from the other clock. */
const SAME_TICK_MS = REFRESH_MS - 30_000
/** While the window is hidden, the timer syncs only this often: the menu-bar dot stays current for half the cost. */
export const HIDDEN_REFRESH_MS = 600_000
/**
 * The whole board, everyone's items on my projects, is fetched again only this often: it costs several times what my work
 * does, and GitHub allows 5,000 points an hour. Refresh always fetches it.
 */
export const BOARD_REFRESH_MS = 3 * REFRESH_MS
/** A show (the window takes focus) this soon after the last good fetch uses the board as it is. */
export const FOCUS_FLOOR_MS = 180_000
/** A rate-limited refresh retries this long after the reset, so GitHub has reset by then. */
const RESET_MARGIN_MS = 1000
const CACHE_FILE = 'cache.json'
const SNAPSHOT_KEY = 'snapshot'
const ERROR_KEY = 'refreshError'

/** The raw fetch result. Boards are rebuilt from it, so settings changes need no fetch. */
export interface Snapshot {
  viewer: string; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]; fetchedAt: string
  /** The GitHub profile name; absent in caches written before it was fetched. */
  viewerName?: string | null
  /** How far back closed work was fetched (YYYY-MM-DD); absent in caches written before it was kept. */
  since?: string
  /**
   * Every item of my projects, for the expanded board without Mine; fetched only while a view asks for it, after my
   * work, and never written to the cache. Nothing that counts my work reads it.
   */
  board?: WorkItem[] | null
}

/** My work's projects, then those only the whole board has. */
function withProjects(mine: ProjectMeta[], more: ProjectMeta[]): ProjectMeta[] {
  const known = new Set(mine.map((p) => p.id))
  return [...mine, ...more.filter((p) => !known.has(p.id))]
}

/** The day the board shows. Held in memory only: every launch opens on today. */
export interface Browse {
  /** YYYY-MM-DD, local; null is today. */
  day: string | null
  /** True while closed work older than the last fetch is on its way. */
  loading: boolean
  /** True when that fetch failed; `retry` tries again. */
  failed: boolean
  retry(): void
  /** Null until the first board is ready. */
  bounds: BrowseBounds | null
  select(day: string | null): void
  step(dir: -1 | 1): void
}
/** The weekly recap's source: the week so far, over every project, unfiltered, as "Your day" sees it. */
export interface Week {
  /** Null before the first fetch. */
  data: RecapData | null
  /** True while the week's earlier days, before what the last fetch covered, are on their way. */
  loading: boolean
  /** True when those days could not be fetched: the note may be short. The next `load` tries again. */
  failed: boolean
  /**
   * Reaches back to the week's Monday when the last fetch did not, through the same fetch as a browsed past day; asked
   * again (each opening of the recap) while it still does not, so a failed reach is retried.
   */
  load(): void
}
/** The last failed refresh, kept with the cache for the next launch. Never holds the token. */
interface StoredError {
  message: string; missing: string[] | null; status: number | null
  /** Rate-limited until then (ISO); absent in caches written before it was kept. */
  resetAt?: string | null
}

/** What needs the user as of the last refresh (each sent at most once), and the query that fetched it. */
interface NotifyBaseline { known: Set<string>; query: string }
const queryKey = (s: Settings) => JSON.stringify([s.mine, s.doneWindowDays])

const openCache = () => load(CACHE_FILE, { defaults: {}, autoSave: false })

function toError(e: StoredError | null | undefined): Error | null {
  if (!e) return null
  if (e.missing) return new TokenScopeError(e.missing)
  if (e.resetAt) return new RateLimitError(e.resetAt)
  return e.status !== null && e.status !== undefined ? new GithubError(e.message, e.status) : new Error(e.message)
}

/**
 * Sends through macOS; asks for permission the first time it is needed, and stays quiet if refused. Sends nothing
 * once `live` says the session that found the changes has ended: the user signed out while permission was asked.
 */
async function deliver(list: AppNotification[], asked: { current: boolean }, live: () => boolean): Promise<void> {
  if (list.length === 0) return
  let granted = await isPermissionGranted()
  if (!granted && !asked.current) {
    asked.current = true
    granted = (await requestPermission()) === 'granted'
  }
  if (!granted || !live()) return
  for (const n of list) sendNotification({ title: n.title, body: n.body })
}

type Cache = Awaited<ReturnType<typeof openCache>>

async function clearCachedData(cache: Cache): Promise<void> {
  await cache.delete(SNAPSHOT_KEY)
  await cache.delete(ERROR_KEY)
}

/** Removes the token and the cached data that belongs to it. */
async function clearSignedInData(): Promise<void> {
  await invoke('token_delete')
  const cache = await openCache()
  await clearCachedData(cache)
  await cache.save()
}

/** Something Go to can open: an issue or pull request of mine, a sub-issue, or a review. */
export interface GoToItem { number: number; title: string; url: string; repo: string }

/** Every fetched item once, by URL, newest number first. */
export function goToItems(snap: Pick<Snapshot, 'items' | 'reviews'> | null): GoToItem[] {
  if (!snap) return []
  const all = [...snap.items.flatMap((i) => [i, ...i.subIssues]), ...snap.reviews.map((r) => r.pr)]
  const byUrl = new Map(all.map((i) => [i.url, { number: i.number, title: i.title, url: i.url, repo: i.repo }]))
  return [...byUrl.values()].sort((a, b) => b.number - a.number)
}

/** How a refresh went: fetched, failed (the offline notice says so), or held back by GitHub's rate limit. */
export type RefreshOutcome = 'ok' | 'failed' | 'paused'

export type UpdateSettings = (patch: Partial<Settings> | ((now: Settings) => Partial<Settings>)) => void

export function useMyWork(): {
  state: ViewState; refresh(): void; lastUpdated: string | null; settings: Settings; setSettings(s: Settings): void
  /** Changes some settings, on top of what they are now rather than what the last render showed. */
  updateSettings: UpdateSettings
  /** A refresh the user asked for (the button, ⌘R): in full, and how it went. */
  refreshNow(): Promise<RefreshOutcome>
  signOut(): Promise<void>; projects: ProjectMeta[]
  /** The signed-in login: "@me" in GitHub filters. Empty before the first fetch. */
  viewer: string; browse: Browse; goTo: GoToItem[]
  /** The user's week, from the settings: its first day, and whether the week bar shows the weekend. */
  weekRule: WeekRule
  /** The name the greeting uses; null before the first fetch. */
  name: string | null
  /**
   * The collapsed dropdown's board: today over every project, with no quick filters and whatever day the full
   * app browses, so it never leaves work out. Null before the first board.
   */
  yourDay: Board | null
  week: Week
  /** A fetch is running, whoever asked for it (a refresh, the timer, a show): the refresh line's streak. */
  fetching: boolean
  /** The stored settings have loaded; before that `settings` holds the defaults. */
  settingsLoaded: boolean
} {
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [lastError, setLastError] = useState<Error | null>(null)
  // The whole board's own failure: my work, fetched before it, is still fresh, so this is no refresh error.
  const [boardError, setBoardError] = useState<Error | null>(null)
  const [hasToken, setHasToken] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(false)
  const settingsRef = useRef(settings)
  const snapshotRef = useRef(snapshot)
  const ready = useRef(false)
  const inFlight = useRef(false)
  const dirty = useRef(false)
  const [initialised, setInitialised] = useState(false)
  // Held in memory only, so the first load after launch has nothing to compare with and sends no burst.
  const baseline = useRef<NotifyBaseline | null>(null)
  const askedPermission = useRef(false)
  const [browsedDay, setBrowsedDay] = useState<string | null>(null)
  // The earliest day browsed this session: every fetch reaches back to it, so it is fetched once.
  const reachBack = useRef<string | null>(null)
  // Bumped by each sign-out: a fetch started in an older session is dropped when it lands.
  const session = useRef(0)
  // When the last fetch finished (ms), for the timer; and when it was good, for the focus floor
  // (null after a failed one).
  const lastFinished = useRef<number | null>(null)
  const lastGood = useRef<number | null>(null)
  // Rate-limited until then (ms): nothing is fetched before it, and a retry is set for it.
  const limitedUntil = useRef<number | null>(null)
  // The last good whole board: when, for which projects and how far back, and the projects only it brought.
  const boardFetch = useRef<{ at: number; key: string; projects: ProjectMeta[] } | null>(null)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const limited = useCallback(() => limitedUntil.current !== null && Date.now() < limitedUntil.current, [])
  // Set below, once refresh exists; the retry timer calls it.
  const refreshRef = useRef<() => void>(() => {})
  const backOff = useCallback((e: RateLimitError) => {
    const until = Date.parse(e.resetAt)
    limitedUntil.current = until
    if (retryTimer.current) clearTimeout(retryTimer.current)
    retryTimer.current = setTimeout(() => { retryTimer.current = null; refreshRef.current() }, until - Date.now() + RESET_MARGIN_MS)
  }, [])
  useEffect(() => () => { if (retryTimer.current) clearTimeout(retryTimer.current) }, [])

  // Writes the cache for the session that `started` it. A write still under way when the user signs out is
  // undone and the undone cache saved, so nothing of the signed-out account is persisted, even when the write
  // throws. Then the write's own error is the one passed on: an undo that fails as well is logged.
  const writeCache = useCallback(async (started: number, write: (cache: Cache) => Promise<void>) => {
    if (session.current !== started) return
    const cache = await openCache()
    if (session.current !== started) return
    const undo = async () => {
      await clearCachedData(cache)
      await cache.save()
    }
    try {
      await write(cache)
    } catch (e) {
      if (session.current !== started) await undo().catch(() => console.warn('Could not clear the cache after a sign-out'))
      throw e
    }
    if (session.current !== started) await undo()
    else await cache.save()
  }, [])

  // The board covers every project, whatever the filter, and a board fetched for other
  // "mine" settings is no baseline.
  const notifyChanges = useCallback((snap: Snapshot, s: Settings, now: Date) => {
    const board = buildBoard({
      items: snap.items, reviews: snap.reviews, projects: snap.projects, mappings: s.statusMappings,
      filterProjectId: null, doneWindowDays: s.doneWindowDays, today: now,
    })
    const query = queryKey(s)
    const known = baseline.current?.query === query ? baseline.current.known : null
    const diff = diffForNotifications(known, board, s.notifications)
    baseline.current = { known: diff.known, query }
    const started = session.current
    deliver(diff.notifications, askedPermission, () => session.current === started).catch(() => console.warn('Could not send notifications'))
  }, [])

  const fetchOnce = useCallback(async () => {
    const started = session.current
    const token = await invoke<string | null>('token_get')
    if (session.current !== started) return
    setHasToken(token !== null)
    if (token === null) {
      setSnapshot(null)
      snapshotRef.current = null
      return
    }
    const now = new Date()
    const s = settingsRef.current
    const doneSince = searchSince(snapshotRef.current?.projects ?? [], now, s.doneWindowDays)
    const since = reachBack.current && reachBack.current < doneSince ? reachBack.current : doneSince
    const result = await fetchMine(token, s.mine, since)
    // Signed out meanwhile: nothing of it is shown, cached or taken as a baseline.
    if (session.current !== started) return
    // The whole board fetched last time stays on show, its projects too, until a fetch brings it anew.
    const board = snapshotRef.current?.board ?? null
    const next: Snapshot = {
      ...result, projects: board ? withProjects(result.projects, boardFetch.current?.projects ?? []) : result.projects,
      fetchedAt: now.toISOString(), since, board,
    }
    snapshotRef.current = next
    setSnapshot(next)
    setLastError(null)
    notifyChanges(next, s, now)
    try {
      await writeCache(started, async (cache) => {
        await cache.set(SNAPSHOT_KEY, { ...next, board: null })
        await cache.set(ERROR_KEY, null)
      })
    } catch {
      // The fresh result stays in memory; a failed write is not a refresh error.
      console.warn('Could not write the cache')
    }
    // Then, while the expanded board shows the whole board, every item of my projects: many pages for a large
    // project. The collapsed dropdown is my work alone, so it never asks GitHub for this.
    if (!wantsWholeBoard(settingsRef.current.filters) || !settingsRef.current.expanded) return
    const ids = projectIdsOf(result.items, result.reviews)
    const key = JSON.stringify([[...ids].sort(), since])
    const last = boardFetch.current
    // Half a tick early: the tick that is due counts from the end of the last fetch.
    if (board && last?.key === key && Date.now() - last.at < BOARD_REFRESH_MS - REFRESH_MS / 2) return
    let whole: Awaited<ReturnType<typeof fetchBoard>>
    try {
      whole = await fetchBoard(token, ids, since, result.viewer)
    } catch (e) {
      // A rate limit pauses every refresh, as for my work; anything else fails the whole board alone.
      if (e instanceof RateLimitError) throw e
      if (session.current === started) setBoardError(e instanceof Error ? e : new Error('Could not load the whole board'))
      return
    }
    if (session.current !== started || snapshotRef.current !== next) return
    setBoardError(null)
    boardFetch.current = { at: Date.now(), key, projects: whole.projects }
    const withBoard: Snapshot = { ...next, board: whole.items, projects: withProjects(result.projects, whole.projects) }
    snapshotRef.current = withBoard
    setSnapshot(withBoard)
  }, [notifyChanges, writeCache])

  const recordError = useCallback(async (e: unknown, started: number) => {
    // Offline mode: the last good snapshot stays, only the error is recorded.
    const err = e instanceof Error ? e : new Error('Refresh failed')
    setLastError(err)
    if (err instanceof RateLimitError) backOff(err)
    const stored: StoredError = { message: err.message, missing: err instanceof TokenScopeError ? err.missing : null,
      status: err instanceof GithubError ? err.status : null, resetAt: err instanceof RateLimitError ? err.resetAt : null }
    try {
      await writeCache(started, (cache) => cache.set(ERROR_KEY, stored))
    } catch {
      console.warn('Could not write the cache')
    }
  }, [backOff, writeCache])

  // Initial load of settings, cache and token presence. Fetching waits for it.
  const init = useCallback(async () => {
    const started = session.current
    try {
      const [s, cache, exists] = await Promise.all([loadSettings(), openCache(), invoke<boolean>('token_exists')])
      const snap = (await cache.get<Snapshot>(SNAPSHOT_KEY)) ?? null
      const err = toError(await cache.get<StoredError | null>(ERROR_KEY))
      settingsRef.current = s
      setSettingsState(s)
      // Signed out meanwhile: what was read belongs to the old account, and the sign-out already set the rest.
      if (session.current === started) {
        snapshotRef.current = snap
        setHasToken(exists)
        setSnapshot(snap)
        setLastError(err)
        // A rate limit from the last session still holds until it resets.
        if (err instanceof RateLimitError && Date.parse(err.resetAt) > Date.now()) backOff(err)
      }
      ready.current = true
      setInitialised(true)
      return true
    } catch (e) {
      if (session.current === started) {
        setHasToken(true)
        setLastError(e instanceof Error ? e : new Error('Could not load Dayline'))
      }
      return false
    }
  }, [backOff])

  // Every refresh: manual, the timer, a show, a settings change. None fetches while rate-limited. One asked for
  // while another runs joins it: the running one fetches once more, and both learn how that went.
  const running = useRef<Promise<RefreshOutcome> | null>(null)
  const run = useCallback((): Promise<RefreshOutcome> => {
    if (ready.current && limited()) return Promise.resolve('paused')
    if (inFlight.current && running.current) {
      dirty.current = true
      return running.current
    }
    inFlight.current = true
    setLoading(true)
    const going = (async (): Promise<RefreshOutcome> => {
      let outcome: RefreshOutcome = 'failed'
      try {
        if (!ready.current && !(await init())) return outcome
        while (!limited()) {
          dirty.current = false
          const started = session.current
          try {
            await fetchOnce()
            limitedUntil.current = null
            lastGood.current = Date.now()
            outcome = 'ok'
          } catch (e) {
            lastGood.current = null
            outcome = e instanceof RateLimitError ? 'paused' : 'failed'
            if (session.current === started) await recordError(e, started)
          }
          // Signed out while it ran: the project fields it kept belong to the old account.
          if (session.current !== started) clearProjectCache()
          lastFinished.current = Date.now()
          if (!dirty.current) break
        }
        return outcome
      } finally {
        inFlight.current = false
        running.current = null
        setLoading(false)
      }
    })()
    running.current = going
    return going
  }, [init, fetchOnce, recordError, limited])
  const refresh = useCallback(() => { void run() }, [run])
  // The user asked: a full refresh, project fields included (past their 30-minute cache), never held back by the
  // focus floor. It says how it went, for the button.
  const refreshNow = useCallback(() => {
    clearProjectCache()
    boardFetch.current = null
    return run()
  }, [run])
  refreshRef.current = refresh

  useEffect(() => { refresh() }, [refresh])

  // Refresh on a timer and each time the dropdown opens (it takes focus), once the initial load is done. A show
  // within three minutes of the last good fetch uses the board as it is; after a failed one it retries, as it does
  // when the network comes back. Hidden, the timer skips every other tick: a
  // tick syncs only when the last fetch finished over half a hidden period's worth past the tick before.
  useEffect(() => {
    if (!initialised) return
    const since = (at: number | null) => (at === null ? Infinity : Date.now() - at)
    let ticked: number | null = null
    // The page's timer and the Rust side's beat both call it; whichever is first counts, and the other is skipped.
    const tick = () => {
      if (since(ticked) < SAME_TICK_MS) return
      ticked = Date.now()
      if (!document.hasFocus() && since(lastFinished.current) < HIDDEN_REFRESH_MS - REFRESH_MS / 2) return
      refresh()
    }
    const timer = setInterval(tick, REFRESH_MS)
    const offs: (() => void)[] = []
    let gone = false
    const hear = (event: string, run: () => void) => {
      listen(event, run)
        .then((off) => { if (gone) off(); else offs.push(off) })
        .catch(() => {}) // outside Tauri the timer alone does it
    }
    hear(SYNC_BEAT, tick)
    hear(STAY_AWAKE, () => {}) // its arrival is all it is for
    const onShow = () => {
      if (since(lastGood.current) < FOCUS_FLOOR_MS) return
      refresh()
    }
    window.addEventListener('focus', onShow)
    window.addEventListener('online', onShow)
    return () => {
      gone = true
      offs.forEach((off) => off())
      clearInterval(timer)
      window.removeEventListener('focus', onShow)
      window.removeEventListener('online', onShow)
    }
  }, [initialised, refresh])

  const signOut = useCallback(async () => {
    clearDescriptions()
    session.current += 1
    await clearSignedInData()
    clearProjectCache()
    clearMetricsHistory()
    limitedUntil.current = null
    if (retryTimer.current) clearTimeout(retryTimer.current)
    retryTimer.current = null
    baseline.current = null
    reachBack.current = null
    boardFetch.current = null
    setBrowsedDay(null)
    snapshotRef.current = null
    setSnapshot(null)
    setLastError(null)
    setBoardError(null)
    setHasToken(false)
  }, [])

  const setSettings = useCallback((s: Settings) => {
    const prev = settingsRef.current
    const queryChanged = JSON.stringify(prev.mine) !== JSON.stringify(s.mine) || prev.doneWindowDays !== s.doneWindowDays
    settingsRef.current = s
    setSettingsState(s)
    void saveSettings(s).catch(() => console.warn('Could not save settings'))
    // Taking Mine away, or expanding with it away, shows the whole board: fetched now, when the last fetch did not
    // bring it.
    const needsWhole = wantsWholeBoard(s.filters) && s.expanded && !snapshotRef.current?.board
    if (queryChanged || needsWhole) refresh()
  }, [refresh])
  const updateSettings = useCallback<UpdateSettings>((patch) => {
    const now = settingsRef.current
    setSettings({ ...now, ...(typeof patch === 'function' ? patch(now) : patch) })
  }, [setSettings])

  // A scoped project the fetch no longer has is dropped once the fetch lands, keeping the filters.
  useEffect(() => {
    if (!snapshot) return
    const s = settingsRef.current
    const tokens = { view: s.view, project: s.filterProjectId, filters: s.filters }
    const known = withKnownProject(tokens, snapshot.projects.map((p) => p.id))
    if (known !== tokens) updateSettings({ filterProjectId: null })
  }, [snapshot, updateSettings])

  // The user's week, for every board: its first day, and whether the week bar shows the weekend.
  const weekRule = useMemo<WeekRule>(
    () => ({ start: settings.weekStart, weekends: settings.showWeekends }), [settings.weekStart, settings.showWeekends],
  )
  const todayBoard = useMemo(() => {
    if (!snapshot) return null
    return buildBoard({
      items: snapshot.items, reviews: snapshot.reviews, projects: snapshot.projects,
      mappings: settings.statusMappings, filterProjectId: settings.filterProjectId,
      doneWindowDays: settings.doneWindowDays, week: weekRule, today: new Date(),
    })
  }, [snapshot, settings, weekRule])

  // A day the current board cannot reach (another project's sprint, a new day) falls back to today.
  const bounds = todayBoard ? browseBounds(todayBoard.mode, new Date()) : null
  const day = browsedDay && bounds && canBrowse(browsedDay, bounds) && browsedDay !== bounds.today ? browsedDay : null

  // Every project, as the menu-bar dot and "Your day" see it.
  const allBoard = useCallback((d: string | null) => (snapshot
    ? buildBoard({
      items: snapshot.items, reviews: snapshot.reviews, projects: snapshot.projects,
      mappings: settings.statusMappings, filterProjectId: null, doneWindowDays: settings.doneWindowDays, week: weekRule, today: new Date(), day: d,
    })
    : null), [snapshot, settings, weekRule])
  const allToday = useMemo(
    () => (settings.filterProjectId === null ? todayBoard : allBoard(null)), [settings.filterProjectId, todayBoard, allBoard],
  )
  // The menu-bar dot is about today across every project, whatever the filters or the day shown.
  const needsYou = allToday?.needsYou ?? 0
  const yourDay = useMemo(() => (allToday ? { ...allToday, needsYou } : null), [allToday, needsYou])

  // The expanded board: my work, or without Mine every item of my projects, once fetched.
  const board = useMemo(() => {
    if (!snapshot || !todayBoard) return null
    const whole = wantsWholeBoard(settings.filters)
    const shown = day || whole
      ? buildBoard({
        items: whole ? [...snapshot.items, ...(snapshot.board ?? [])] : snapshot.items, reviews: snapshot.reviews,
        projects: snapshot.projects, mappings: settings.statusMappings, filterProjectId: settings.filterProjectId,
        doneWindowDays: settings.doneWindowDays, week: weekRule, today: new Date(), day, whole,
      })
      : todayBoard
    const fctx = { mode: shown.mode, today: new Date(), projects: snapshot.projects, viewer: snapshot.viewer }
    const filtered = filterBoard(shown, settings.filters, fctx, settings.query)
    return { ...filtered, needsYou, hidden: hiddenCounts(shown, settings.filters, fctx, settings.query) }
  }, [snapshot, settings, weekRule, todayBoard, day, needsYou])

  const covered = snapshot
    ? snapshot.since ?? searchSince(snapshot.projects, new Date(snapshot.fetchedAt), settings.doneWindowDays)
    : null
  const reaching = covered !== null && needsReachBack(day, covered)
  useEffect(() => {
    if (!reaching || !day || (reachBack.current !== null && reachBack.current <= day)) return
    reachBack.current = day
    refresh()
  }, [reaching, day, refresh])

  // The recap's week reaches back like a browsed day: the earliest of the two is what every fetch covers.
  const coveredRef = useRef(covered)
  coveredRef.current = covered
  const weekStart = recapStart(new Date(), weekRule.start)
  const loadWeek = useCallback(() => {
    const monday = recapStart(new Date(), weekRule.start)
    const have = coveredRef.current
    if (have === null || !needsReachBack(monday, have)) return
    if (reachBack.current === null || reachBack.current > monday) reachBack.current = monday
    refresh()
  }, [refresh, weekRule.start])
  const weekData = useMemo<RecapData | null>(() => (snapshot && allToday
    ? { items: snapshot.items, reviews: snapshot.reviews, projects: snapshot.projects, board: allToday }
    : null), [snapshot, allToday])
  const weekShort = covered !== null && needsReachBack(weekStart, covered)
  const week: Week = {
    data: weekData, loading: weekShort && loading, failed: weekShort && !loading && lastError !== null, load: loadWeek,
  }

  const select = useCallback((d: string | null) => setBrowsedDay(d), [])
  // Stable, and from the latest state, so quick presses each take a step.
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const step = useCallback((dir: -1 | 1) => setBrowsedDay((prev) => {
    const b = boundsRef.current
    if (!b) return prev
    return stepDay(prev && canBrowse(prev, b) && prev !== b.today ? prev : null, dir, b)
  }), [])
  const browse: Browse = {
    day, loading: reaching && loading, failed: reaching && !loading && lastError !== null, retry: refresh, bounds, select, step,
  }

  const derived = deriveViewState({
    hasToken: hasToken !== false,
    cache: board && snapshot ? { board, fetchedAt: snapshot.fetchedAt } : null,
    lastError,
    loading: loading || hasToken === null,
  })
  // A failed whole board is said only where it shows, and only when nothing worse is.
  const boardFailed = boardError !== null && settings.expanded && wantsWholeBoard(settings.filters)
  const state: ViewState = derived.kind === 'ready' && !derived.notice && boardFailed
    ? { ...derived, notice: { kind: 'board_failed' } } : derived

  const goTo = useMemo(() => goToItems(snapshot), [snapshot])

  return {
    state, refresh, refreshNow, lastUpdated: snapshot?.fetchedAt ?? null, settings, setSettings, updateSettings, signOut,
    projects: snapshot?.projects ?? [], viewer: snapshot?.viewer ?? '', browse, goTo,
    name: snapshot ? firstName(snapshot.viewerName, snapshot.viewer) : null, yourDay, week, fetching: loading,
    settingsLoaded: initialised, weekRule,
  }
}
