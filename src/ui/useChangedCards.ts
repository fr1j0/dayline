import { useEffect, useRef, useState } from 'react'
import type { Board } from '../domain/types'
import { cardStates, changedSince, type CardStates } from '../rules/changed'
import { MOTION } from './motion'

const NONE: ReadonlySet<string> = new Set()

/**
 * The cards to glow: those whose state changed with the latest refresh (a new `refreshId`), compared with
 * the board as it was shown just before it. The glow plays once, for MOTION.glow; the first board seen, a
 * filter, a size or another day (the same refreshId) glow nothing. Reduced motion is the CSS guard's job.
 *
 * After a launch from cache, the first refresh compares with the cached board, so the cards that changed while
 * Dayline was closed glow: that is on purpose, it shows what changed since the user last looked.
 */
export function useChangedCards(board: Board, refreshId: string | null | undefined): ReadonlySet<string> {
  const last = useRef<{ refreshId: string | null | undefined; states: CardStates } | null>(null)
  const [glowing, setGlowing] = useState<ReadonlySet<string>>(NONE)
  useEffect(() => {
    const states = cardStates(board)
    const before = last.current
    last.current = { refreshId, states }
    if (!before || before.refreshId === refreshId) return
    const changed = changedSince(before.states, states)
    if (changed.size > 0) setGlowing(changed)
  }, [board, refreshId])
  useEffect(() => {
    if (glowing.size === 0) return
    const t = setTimeout(() => setGlowing(NONE), MOTION.glow)
    return () => clearTimeout(t)
  }, [glowing])
  return glowing
}
