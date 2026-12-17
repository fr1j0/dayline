import { useLayoutEffect, useRef, type RefObject } from 'react'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'

/** How far the board slides on a day change. */
const SLIDE_PX = 12

/**
 * When the day shown changes, the content slides a little in that direction while it fades up: a later day
 * comes in from the right, an earlier one from the left. `day` is YYYY-MM-DD, null for today (`today`).
 * The first show and reduced motion stay still.
 */
export function useDaySlide<T extends HTMLElement>(ref: RefObject<T | null>, day: string | null, today: string): void {
  const last = useRef(day ?? today)
  useLayoutEffect(() => {
    const now = day ?? today
    const was = last.current
    last.current = now
    const el = ref.current
    if (now === was || !canAnimate(el) || reducedMotion()) return
    const dir = now > was ? 1 : -1
    el.animate(
      [{ transform: `translateX(${dir * SLIDE_PX}px)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }],
      { duration: MOTION.slow, easing: EASE },
    )
  }, [ref, day, today])
}
