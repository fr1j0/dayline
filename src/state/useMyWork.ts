import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { load } from '@tauri-apps/plugin-store'
import { fetchMine } from '../data/fetchMine'
import { GithubError, TokenScopeError } from '../data/graphql'
import type { ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
import { diffForNotifications, type AppNotification } from '../notify/diff'
import { buildBoard } from '../rules/board'
import { searchSince } from '../rules/time'
import {
  DEFAULT_SETTINGS, SETTINGS_FILE, SETTINGS_KEY, loadSettings, mergeSettings, saveSettings, type Settings,
} from './settings'
import { deriveViewState, type ViewState } from './viewState'

export const REFRESH_MS = 300_000
const CACHE_FILE = 'cache.json'
const SNAPSHOT_KEY = 'snapshot'
const ERROR_KEY = 'refreshError'

/** The raw fetch result. Boards are rebuilt from it, so settings changes need no fetch. */
export interface Snapshot {
  viewer: string; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]; fetchedAt: string
}
/** What the main window tells the panel about the last failed refresh. Never holds the token. */
interface StoredError { message: string; missing: string[] | null; status: number | null }

/** What needs the user as of the last refresh (each sent at most once), and the query that fetched it. */
interface NotifyBaseline { known: Set<string>; query: string }
const queryKey = (s: Settings) => JSON.stringify([s.mine, s.doneWindowDays])

const openCache = () => load(CACHE_FILE, { defaults: {}, autoSave: false })

function toError(e: StoredError | null | undefined): Error | null {
  if (!e) return null
  if (e.missing) return new TokenScopeError(e.missing)
  return e.status !== null && e.status !== undefined ? new GithubError(e.message, e.status) : new Error(e.message)
}

/** Sends through macOS; asks for permission the first time it is needed, and stays quiet if refused. */
async function deliver(list: AppNotification[], asked: { current: boolean }): Promise<void> {
  if (list.length === 0) return
  let granted = await isPermissionGranted()
  if (!granted && !asked.current) {
    asked.current = true
    granted = (await requestPermission()) === 'granted'
  }
  if (!granted) return
  for (const n of list) sendNotification({ title: n.title, body: n.body })
}

/** Removes the token and the cached data that belongs to it. */
async function clearSignedInData(): Promise<void> {
  await invoke('token_delete')
  const cache = await openCache()
  await cache.delete(SNAPSHOT_KEY)
  await cache.delete(ERROR_KEY)
  await cache.save()
}

export function useMyWork(role: 'main' | 'panel'): {
  state: ViewState; refresh(): void; lastUpdated: string | null; settings: Settings; setSettings(s: Settings): void
  signOut(): Promise<void>; projects: ProjectMeta[]
} {
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [lastError, setLastError] = useState<Error | null>(null)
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

  // Only the main window fetches, so only it notifies. The board covers every project,
  // whatever the filter, and a board fetched for other "mine" settings is no baseline.
  const notifyChanges = useCallback((snap: Snapshot, s: Settings, now: Date) => {
    const board = buildBoard({
      items: snap.items, reviews: snap.reviews, projects: snap.projects, mappings: s.statusMappings,
      filterProjectId: null, doneWindowDays: s.doneWindowDays, today: now,
    })
    const query = queryKey(s)
    const known = baseline.current?.query === query ? baseline.current.known : null
    const diff = diffForNotifications(known, board, s.notifications)
    baseline.current = { known: diff.known, query }
    deliver(diff.notifications, askedPermission).catch(() => console.warn('Could not send notifications'))
  }, [])

  const fetchOnce = useCallback(async () => {
    const token = await invoke<string | null>('token_get')
    setHasToken(token !== null)
    if (token === null) {
      setSnapshot(null)
      snapshotRef.current = null
      return
    }
    const now = new Date()
    const s = settingsRef.current
    const since = searchSince(snapshotRef.current?.projects ?? [], now, s.doneWindowDays)
    const result = await fetchMine(token, s.mine, since)
    const next: Snapshot = { ...result, fetchedAt: now.toISOString() }
    snapshotRef.current = next
    setSnapshot(next)
    setLastError(null)
    notifyChanges(next, s, now)
    try {
      const cache = await openCache()
      await cache.set(SNAPSHOT_KEY, next)
      await cache.set(ERROR_KEY, null)
      await cache.save()
    } catch {
      // The fresh result stays in memory; a failed write is not a refresh error.
      console.warn('Could not write the cache')
    }
  }, [notifyChanges])

  const recordError = useCallback(async (e: unknown) => {
    // Offline mode: the last good snapshot stays, only the error is recorded.
    const err = e instanceof Error ? e : new Error('Refresh failed')
    setLastError(err)
    try {
      const cache = await openCache()
      const stored: StoredError = { message: err.message, missing: err instanceof TokenScopeError ? err.missing : null,
        status: err instanceof GithubError ? err.status : null }
      await cache.set(ERROR_KEY, stored)
      await cache.save()
    } catch {
      console.warn('Could not write the cache')
    }
  }, [])

  // Initial load of settings, cache and token presence. Fetching waits for it.
  const init = useCallback(async () => {
    try {
      const [s, cache, exists] = await Promise.all([loadSettings(), openCache(), invoke<boolean>('token_exists')])
      const snap = (await cache.get<Snapshot>(SNAPSHOT_KEY)) ?? null
      const err = toError(await cache.get<StoredError | null>(ERROR_KEY))
      settingsRef.current = s
      snapshotRef.current = snap
      setSettingsState(s)
      setHasToken(exists)
      setSnapshot(snap)
      setLastError(err)
      ready.current = true
      setInitialised(true)
      return true
    } catch (e) {
      setHasToken(true)
      setLastError(e instanceof Error ? e : new Error('Could not load Dayline'))
      return false
    }
  }, [])

  const refresh = useCallback(() => {
    if (role !== 'main') return
    if (inFlight.current) {
      dirty.current = true
      return
    }
    inFlight.current = true
    setLoading(true)
    void (async () => {
      try {
        if (!ready.current && !(await init())) return
        do {
          dirty.current = false
          try {
            await fetchOnce()
          } catch (e) {
            await recordError(e)
          }
        } while (dirty.current)
      } finally {
        inFlight.current = false
        setLoading(false)
      }
    })()
  }, [role, init, fetchOnce, recordError])

  useEffect(() => {
    if (role === 'main') refresh()
    else void init()
  }, [role, refresh, init])

  // Main: refresh on a timer and on window focus, once the initial load is done.
  useEffect(() => {
    if (role !== 'main' || !initialised) return
    const timer = setInterval(refresh, REFRESH_MS)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [role, initialised, refresh])

  // Both windows follow store changes made by the other window.
  useEffect(() => {
    const unlisten: Array<() => void> = []
    let live = true
    void (async () => {
      try {
        const settingsStore = await load(SETTINGS_FILE, { defaults: {}, autoSave: false })
        unlisten.push(await settingsStore.onKeyChange<Partial<Settings>>(SETTINGS_KEY, (v) => {
          const next = mergeSettings(v)
          settingsRef.current = next
          setSettingsState(next)
        }))
        if (role === 'panel') {
          const cache = await openCache()
          const recheckToken = () => { void invoke<boolean>('token_exists').then(setHasToken, () => {}) }
          unlisten.push(
            await cache.onKeyChange<Snapshot>(SNAPSHOT_KEY, (v) => { setSnapshot(v ?? null); recheckToken() }),
            await cache.onKeyChange<StoredError | null>(ERROR_KEY, (v) => { setLastError(toError(v)); recheckToken() }),
          )
        }
      } catch {
        console.warn('Could not follow store changes')
      }
      if (!live) unlisten.forEach((u) => u())
    })()
    return () => { live = false; unlisten.forEach((u) => u()) }
  }, [role])

  const signOut = useCallback(async () => {
    await clearSignedInData()
    baseline.current = null
    snapshotRef.current = null
    setSnapshot(null)
    setLastError(null)
    setHasToken(false)
  }, [])

  const setSettings = useCallback((s: Settings) => {
    const prev = settingsRef.current
    const queryChanged = JSON.stringify(prev.mine) !== JSON.stringify(s.mine) || prev.doneWindowDays !== s.doneWindowDays
    settingsRef.current = s
    setSettingsState(s)
    void saveSettings(s).catch(() => console.warn('Could not save settings'))
    if (role === 'main' && queryChanged) refresh()
  }, [role, refresh])

  const board = useMemo(() => {
    if (!snapshot) return null
    return buildBoard({
      items: snapshot.items, reviews: snapshot.reviews, projects: snapshot.projects,
      mappings: settings.statusMappings, filterProjectId: settings.filterProjectId,
      doneWindowDays: settings.doneWindowDays, today: new Date(),
    })
  }, [snapshot, settings])

  const state = deriveViewState({
    hasToken: hasToken !== false,
    cache: board && snapshot ? { board, fetchedAt: snapshot.fetchedAt } : null,
    lastError,
    loading: loading || hasToken === null,
  })

  return {
    state, refresh, lastUpdated: snapshot?.fetchedAt ?? null, settings, setSettings, signOut,
    projects: snapshot?.projects ?? [],
  }
}
