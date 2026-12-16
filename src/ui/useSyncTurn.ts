import { useEffect, type RefObject } from 'react'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'

/**
 * The sync icon moves only for a refresh the user asked for (a click or ⌘R). While it runs (`busy`) the icon
 * spins steadily, one turn per MOTION.turn, linear; when it ends the icon eases on to the end of the turn it is
 * in, over MOTION.med, never snapping back. Refreshes nobody asked for (the timer, a show) leave it still.
 * Nothing under reduced motion.
 */
export function useSyncTurn(icon: RefObject<HTMLElement | null>, busy: boolean): void {
  useEffect(() => {
    if (!busy) return
    const el = icon.current
    if (!canAnimate(el) || reducedMotion()) return
    const spin = el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
      duration: MOTION.turn, iterations: Infinity, easing: 'linear',
    })
    return () => {
      const into = (Number(spin.currentTime ?? 0) % MOTION.turn) / MOTION.turn * 360
      spin.cancel()
      // Gone (unmounted) by then: nothing left to turn.
      if (!el.isConnected || !canAnimate(el)) return
      el.animate([{ transform: `rotate(${into}deg)` }, { transform: 'rotate(360deg)' }], { duration: MOTION.med, easing: EASE })
    }
  }, [busy, icon])
}
