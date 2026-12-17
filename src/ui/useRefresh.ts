import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefreshOutcome } from '../state/useMyWork'

/** How long the button says "Up to date" before it reads "Refresh" again. */
export const DONE_MS = 2000

export type RefreshPhase = 'idle' | 'busy' | 'done'

/**
 * The Refresh button's state, shared by the expanded footer and ⌘R (in either size): busy while the fetch runs
 * (asks meanwhile are ignored), then "Up to date" for 2s; a failure goes straight back, counted so the button can shake once (the
 * offline notice says the rest). Nothing is asked while GitHub rate-limits; each such ask is counted, so the button
 * can answer it.
 */
export function useRefresh(refreshNow: () => Promise<RefreshOutcome>, paused: boolean): {
  phase: RefreshPhase; failures: number
  /** Bumped by each ask while paused (⌘R or a click): the button shakes and announces the pause. */
  refused: number
  run(): void
} {
  const [phase, setPhase] = useState<RefreshPhase>('idle')
  const [failures, setFailures] = useState(0)
  const [refused, setRefused] = useState(0)
  const busy = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const run = useCallback(() => {
    if (busy.current) return
    if (paused) {
      setRefused((n) => n + 1)
      return
    }
    busy.current = true
    if (timer.current) clearTimeout(timer.current)
    setPhase('busy')
    // A refresh that throws is a failure like any other, so the button never sticks busy.
    void refreshNow().catch((): RefreshOutcome => 'failed').then((outcome) => {
      busy.current = false
      if (!alive.current) return
      if (outcome !== 'ok') {
        setPhase('idle')
        if (outcome === 'failed') setFailures((n) => n + 1)
        return
      }
      setPhase('done')
      timer.current = setTimeout(() => setPhase('idle'), DONE_MS)
    })
  }, [refreshNow, paused])

  return { phase, failures, refused, run }
}
