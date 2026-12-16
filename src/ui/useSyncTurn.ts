import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'

/** A refresh landing this soon after a click is that click's refresh: the icon already turned for it. */
const SAME_REFRESH_MS = 3000

/**
 * The sync icon turns once per refresh (360° over MOTION.spin): when `lastUpdated` moves on, or at once when
 * the user asks for one, in which case the refresh it brings does not turn it a second time. Nothing on first
 * show; nothing under reduced motion. Returns what to call on a click.
 */
export function useSyncTurn(icon: RefObject<HTMLElement | null>, lastUpdated: string | null): () => void {
  const clicked = useRef(-Infinity)
  const seen = useRef(lastUpdated)
  const turn = useCallback(() => {
    const el = icon.current
    if (!canAnimate(el) || reducedMotion()) return
    el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: MOTION.spin, easing: EASE })
  }, [icon])
  useEffect(() => {
    if (seen.current === lastUpdated) return
    seen.current = lastUpdated
    if (performance.now() - clicked.current < SAME_REFRESH_MS) { clicked.current = -Infinity; return }
    turn()
  }, [lastUpdated, turn])
  return useCallback(() => { clicked.current = performance.now(); turn() }, [turn])
}
