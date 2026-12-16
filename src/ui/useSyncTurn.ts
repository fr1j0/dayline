import { useEffect, useRef, type RefObject } from 'react'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'

/** A refresh landing this soon after the spin stopped is the one the spin stood for: it does not turn again. */
const SAME_REFRESH_MS = 3000

/**
 * The sync icon's motion. While a refresh the user asked for runs (`busy`) it spins steadily, one turn per
 * MOTION.turn, linear; when that ends it eases on to the end of the turn it is in, over MOTION.med, never
 * snapping back. A refresh it did not ask for (the timer, a show) turns it once, over MOTION.spin, when
 * `lastUpdated` moves on. Nothing on first show; nothing under reduced motion.
 */
export function useSyncTurn(icon: RefObject<HTMLElement | null>, lastUpdated: string | null, busy = false): void {
  const seen = useRef(lastUpdated)
  const spinning = useRef(false)
  const stoppedAt = useRef(-Infinity)

  useEffect(() => {
    if (!busy) return
    spinning.current = true
    const el = icon.current
    const spin = canAnimate(el) && !reducedMotion()
      ? el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
        duration: MOTION.turn, iterations: Infinity, easing: 'linear',
      })
      : null
    return () => {
      spinning.current = false
      stoppedAt.current = performance.now()
      if (!spin || !el) return
      const into = (Number(spin.currentTime ?? 0) % MOTION.turn) / MOTION.turn * 360
      spin.cancel()
      // Gone (unmounted) by then: nothing left to turn.
      if (!el.isConnected || !canAnimate(el)) return
      el.animate([{ transform: `rotate(${into}deg)` }, { transform: 'rotate(360deg)' }], { duration: MOTION.med, easing: EASE })
    }
  }, [busy, icon])

  useEffect(() => {
    if (seen.current === lastUpdated) return
    seen.current = lastUpdated
    if (busy || spinning.current || performance.now() - stoppedAt.current < SAME_REFRESH_MS) return
    const el = icon.current
    if (!canAnimate(el) || reducedMotion()) return
    el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: MOTION.spin, easing: EASE })
  }, [lastUpdated, busy, icon])
}
