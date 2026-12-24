import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { fetchHistory } from '../data/history'
import type { HistoryPart } from '../data/reads'
import type { MetricsHistory, WeekRule } from '../domain/types'
import { recapStart } from '../rules/recap'
import { addDays } from '../rules/time'
import { setReadProgress } from './readProgress'

/** How long a loaded history is served from memory before the next visit to Metrics, or change of the board, reads it again: a read costs 37 points of GitHub's 5,000 an hour. */
export const HISTORY_CACHE_MS = 5 * 60_000
/** The history reaches back to the first day of the week four weeks before this one. */
const WEEKS_BACK = 4

export interface MetricsHistoryState {
  data: MetricsHistory | null; loading: boolean; failed: boolean
  /** Reads the history again when it is not fresh; with `anyway`, however fresh it is. */
  load(anyway?: boolean): void
}

interface Cached { at: number; data: MetricsHistory }

// Memory only, keyed by viewer and first day (which follows the week start); nothing here is written to disk.
const cache = new Map<string, Cached>()
const inflight = new Map<string, Promise<MetricsHistory | null>>()
/** Told when a part of a read lands in the cache. */
const listeners = new Set<(key: string) => void>()
let generation = 0

/** Sign-out: forget every loaded history, and drop the result of any read still on its way. */
export function clearMetricsHistory(): void {
  generation += 1
  cache.clear()
  inflight.clear()
  setReadProgress(null)
}

const isFresh = (c: Cached | undefined): c is Cached => c != null && Date.now() - c.at < HISTORY_CACHE_MS
const sinceOf = (now: Date, weekStart: WeekRule['start']) => addDays(recapStart(now, weekStart), -7 * WEEKS_BACK)
const keyOf = (viewer: string, since: string) => `${viewer}|${since}`

/** Puts a part in place of the older one; the history stays as old as its last full read. With no older one there is nothing to show it beside. */
function landPart(key: string, { lists, truncated }: HistoryPart): void {
  const older = cache.get(key)
  if (!older) return
  cache.set(key, { at: older.at, data: { ...older.data, ...lists, truncated: { ...older.data.truncated, ...truncated } } })
  for (const listener of listeners) listener(key)
}

function start(key: string, viewer: string, since: string, now: Date): Promise<MetricsHistory | null> {
  const run = generation
  setReadProgress(null)
  const p = (async () => {
    const token = await invoke<string | null>('token_get')
    if (!token) throw new Error('no token')
    const data = await fetchHistory(
      token, viewer, since, now, undefined,
      (p) => { if (run === generation) setReadProgress(p) }, (part) => { if (run === generation) landPart(key, part) },
    )
    if (run === generation) cache.set(key, { at: Date.now(), data })
    return run === generation ? data : null
  })()
  inflight.set(key, p)
  const done = () => { if (inflight.get(key) === p) inflight.delete(key) }
  p.then(done, done)
  return p
}

/** While `paused` (GitHub rate-limits) nothing is read: `load` waits, and is a new one when the pause ends, so an open page loads then. */
export function useMetricsHistory(viewer: string | null, week: WeekRule, paused = false): MetricsHistoryState {
  const weekStart = week.start
  const currentKey = viewer ? keyOf(viewer, sinceOf(new Date(), weekStart)) : null
  const [data, setData] = useState<MetricsHistory | null>(() => (currentKey ? cache.get(currentKey)?.data ?? null : null))
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const keyRef = useRef(currentKey)
  keyRef.current = currentKey
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    const listener = (key: string) => { if (key === keyRef.current) setData(cache.get(key)?.data ?? null) }
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, [])
  // Before the page's own effect: that one loads the new key, and what it sets must not be reset after it.
  useLayoutEffect(() => { setData(currentKey ? cache.get(currentKey)?.data ?? null : null); setFailed(false); setLoading(false) }, [currentKey])

  // A new `load` for each key, the turn of the week included, so a page that is open fetches again.
  const load = useCallback((anyway = false) => {
    if (!viewer) return
    const now = new Date()
    const since = sinceOf(now, weekStart)
    const key = keyOf(viewer, since)
    const hit = cache.get(key)
    if (isFresh(hit) && !anyway) { setData(hit.data); return }
    if (paused) return
    const p = inflight.get(key) ?? start(key, viewer, since, now)
    const current = () => alive.current && keyRef.current === key
    setLoading(true)
    setFailed(false)
    p.then(
      (result) => { if (current()) { if (result) setData(result); setLoading(false) } },
      () => { if (current()) { setFailed(true); setLoading(false) } },
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, weekStart, currentKey, paused])

  return { data, loading, failed, load }
}
