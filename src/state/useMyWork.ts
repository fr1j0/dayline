import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { load } from '@tauri-apps/plugin-store'
import { fetchMine } from '../data/fetchMine'
import { TokenScopeError } from '../data/graphql'
import type { ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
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
interface StoredError { message: string; missing: string[] | null }

const openCache = () => load(CACHE_FILE, { defaults: {}, autoSave: false })

function toError(e: StoredError | null | undefined): Error | null {
  if (!e) return null
  return e.missing ? new TokenScopeError(e.missing) : new Error(e.message)
}

export function useMyWork(role: 'main' | 'panel'): {
  state: ViewState; refresh(): void; lastUpdated: string | null; settings: Settings; setSettings(s: Settings): void
} {
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [lastError, setLastError] = useState<Error | null>(null)
  const [hasToken, setHasToken] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(false)
  const settingsRef = useRef(settings)
  const snapshotRef = useRef(snapshot)
  const inFlight = useRef(false)
  settingsRef.current = settings
  snapshotRef.current = snapshot

  const refresh = useCallback(() => {
    if (role !== 'main' || inFlight.current) return
    inFlight.current = true
    setLoading(true)
    void (async () => {
      const cache = await openCache()
      try {
        const token = await invoke<string | null>('token_get')
        setHasToken(token !== null)
        if (token === null) return
        const now = new Date()
        const s = settingsRef.current
        const since = searchSince(snapshotRef.current?.projects ?? [], now, s.doneWindowDays)
        const result = await fetchMine(token, s.mine, since)
        const next: Snapshot = { ...result, fetchedAt: now.toISOString() }
        await cache.set(SNAPSHOT_KEY, next)
        await cache.set(ERROR_KEY, null)
        await cache.save()
        setSnapshot(next)
        setLastError(null)
      } catch (e) {
        // Offline mode: the last good snapshot stays, only the error is recorded.
        const err = e instanceof Error ? e : new Error('Refresh failed')
        setLastError(err)
        const stored: StoredError = { message: err.message, missing: err instanceof TokenScopeError ? err.missing : null }
        await cache.set(ERROR_KEY, stored)
        await cache.save()
      } finally {
        inFlight.current = false
        setLoading(false)
      }
    })()
  }, [role])

  // Initial load of settings, cache and token presence.
  useEffect(() => {
    let live = true
    void (async () => {
      const [s, cache, token] = await Promise.all([loadSettings(), openCache(), invoke<string | null>('token_get')])
      if (!live) return
      setSettingsState(s)
      setHasToken(token !== null)
      setSnapshot((await cache.get<Snapshot>(SNAPSHOT_KEY)) ?? null)
      setLastError(toError(await cache.get<StoredError | null>(ERROR_KEY)))
      if (role === 'main') refresh()
    })()
    return () => { live = false }
  }, [role, refresh])

  // Main: refresh on a timer and on window focus.
  useEffect(() => {
    if (role !== 'main') return
    const timer = setInterval(refresh, REFRESH_MS)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [role, refresh])

  // Both windows follow store changes made by the other window.
  useEffect(() => {
    const unlisten: Array<() => void> = []
    let live = true
    void (async () => {
      const settingsStore = await load(SETTINGS_FILE, { defaults: {}, autoSave: false })
      const un1 = await settingsStore.onKeyChange<Partial<Settings>>(SETTINGS_KEY, (v) => setSettingsState(mergeSettings(v)))
      unlisten.push(un1)
      if (role === 'panel') {
        const cache = await openCache()
        unlisten.push(
          await cache.onKeyChange<Snapshot>(SNAPSHOT_KEY, (v) => setSnapshot(v ?? null)),
          await cache.onKeyChange<StoredError | null>(ERROR_KEY, (v) => setLastError(toError(v))),
        )
      }
      if (!live) unlisten.forEach((u) => u())
    })()
    return () => { live = false; unlisten.forEach((u) => u()) }
  }, [role])

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s)
    void saveSettings(s)
  }, [])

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

  return { state, refresh, lastUpdated: snapshot?.fetchedAt ?? null, settings, setSettings }
}
