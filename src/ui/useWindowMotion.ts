import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { listen } from '@tauri-apps/api/event'
import { DROPDOWN_SHOWN } from './Greeting'
import { canAnimate, EASE, EASE_WINDOW, MOTION, reducedMotion } from './motion'
import { fadeGhost, ghostOf } from './useFlip'

/**
 * The window's two moments, on `root` (the page's content box):
 * - Each time the Rust side shows the dropdown, the page grows from the menu bar: scale .97 to 1 from its top
 *   centre while it fades in, on the window's gentle curve.
 * - Collapsing or expanding crossfades the two views while the window resizes: the old one, as a ghost laid
 *   over the new, fades out as the new fades in, so the window never shows empty.
 *
 * There is no close motion: the Rust side hides the window on blur and on a tray click, at once, so the page
 * cannot hold the hide for an animation. Reduced motion stays still.
 */
export function useWindowMotion<T extends HTMLElement>(root: RefObject<T | null>, expanded: boolean): void {
  useEffect(() => {
    const grow = () => {
      const el = root.current
      if (!canAnimate(el) || reducedMotion()) return
      el.style.transformOrigin = '50% 0'
      el.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], {
        duration: MOTION.open, easing: EASE_WINDOW,
      })
    }
    let off: (() => void) | null = null
    let gone = false
    listen(DROPDOWN_SHOWN, grow).then((u) => { if (gone) u(); else off = u }).catch(() => {})
    return () => { gone = true; off?.() }
  }, [root])

  // The old view, copied during the render that switches size, before React changes it (React may reuse the
  // very same node for the new view, so a reference would not do).
  const was = useRef(expanded)
  const old = useRef<{ el: HTMLElement; box: DOMRect } | null>(null)
  if (was.current !== expanded) {
    was.current = expanded
    const el = root.current?.firstElementChild
    old.current = el instanceof HTMLElement && !reducedMotion()
      ? { el: el.cloneNode(true) as HTMLElement, box: el.getBoundingClientRect() } : null
  }
  useLayoutEffect(() => {
    const prev = old.current
    old.current = null
    const host = root.current
    const now = host?.firstElementChild
    if (!prev || !host || !canAnimate(now as HTMLElement)) return
    const ghost = ghostOf(prev.el, prev.box, null, host)
    if (ghost) fadeGhost(ghost, [{ opacity: 1 }, { opacity: 0 }], MOTION.med)
    ;(now as HTMLElement).animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.med, easing: EASE })
  }, [expanded, root])
}
