import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { listen } from '@tauri-apps/api/event'
import { DROPDOWN_SHOWN } from './useOnShow'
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
 *
 * The Rust side announces only shows of a hidden window. As a second guard, a show while the page has stayed
 * visible and focused since the last grow does not grow again: the page notes when it blurs or is hidden.
 */
export function useWindowMotion<T extends HTMLElement>(root: RefObject<T | null>, expanded: boolean): void {
  useEffect(() => {
    // Whether the page has been away (blurred or hidden) since it last grew. It starts away: the first show
    // follows a launch.
    let away = true
    const leave = () => { away = true }
    const hidden = () => { if (document.visibilityState === 'hidden') away = true }
    window.addEventListener('blur', leave)
    document.addEventListener('visibilitychange', hidden)
    const grow = () => {
      const stayed = !away && document.visibilityState === 'visible' && document.hasFocus()
      away = false
      if (stayed) return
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
    return () => {
      gone = true
      off?.()
      window.removeEventListener('blur', leave)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [root])

  useCrossfade(root, expanded)
}

/**
 * Crossfades `root`'s view when `key` changes: the old view, as a ghost laid over the new, fades out as the new
 * fades in, over --t-med, so the area never shows empty or snaps. Used for collapse/expand and for Board/Table.
 */
export function useCrossfade<T extends HTMLElement>(root: RefObject<T | null>, key: unknown): void {
  // The old view, copied during the render that brings the new key, before React changes it (React may reuse
  // the very same node for the new view, so a reference would not do).
  const was = useRef(key)
  const old = useRef<Snapshot | null>(null)
  if (was.current !== key) {
    was.current = key
    const el = root.current?.firstElementChild
    old.current = el instanceof HTMLElement && !reducedMotion() ? snapshot(el) : null
  }
  useLayoutEffect(() => {
    const prev = old.current
    old.current = null
    const host = root.current
    const now = host?.firstElementChild
    if (!prev || !host || !canAnimate(now as HTMLElement)) return
    const ghost = ghostOf(prev.el, prev.box, null, host)
    if (ghost) restoreScroll(ghost, prev.scrolls)
    if (ghost) fadeGhost(ghost, [{ opacity: 1 }, { opacity: 0 }], MOTION.med)
    ;(now as HTMLElement).animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.med, easing: EASE })
  }, [key, root])
}

/** A copy of a view, where it sat, and where its scrollers were scrolled to (a copy starts at the top). */
interface Snapshot { el: HTMLElement; box: DOMRect; scrolls: [index: number, top: number, left: number][] }

function snapshot(el: HTMLElement): Snapshot {
  const scrolls: Snapshot['scrolls'] = []
  ;[el, ...el.querySelectorAll('*')].forEach((n, i) => {
    if (n.scrollTop || n.scrollLeft) scrolls.push([i, n.scrollTop, n.scrollLeft])
  })
  return { el: el.cloneNode(true) as HTMLElement, box: el.getBoundingClientRect(), scrolls }
}

/** Scrolls the ghost's scrollers back to where the view's were; only possible once it is in the page. */
function restoreScroll(ghost: HTMLElement, scrolls: Snapshot['scrolls']): void {
  if (!scrolls.length) return
  const nodes = [ghost, ...ghost.querySelectorAll('*')]
  for (const [i, top, left] of scrolls) {
    const n = nodes[i]
    if (!n) continue
    n.scrollTop = top
    n.scrollLeft = left
  }
}
