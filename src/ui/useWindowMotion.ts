import { useLayoutEffect, useRef, type RefObject } from 'react'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'
import { fadeGhost, ghostOf } from './useFlip'

/**
 * The window's one moment, on `root` (the page's content box): collapsing or expanding crossfades the two views
 * while the window resizes: the old one, as a ghost laid over the new, fades out as the new fades in, so the window
 * never shows empty.
 *
 * Showing and hiding the window have no motion: it appears and goes at once, as a standard Mac menu-bar window does.
 * (A fade on each show flickered: macOS shows the last frame first, then the fade blanked it.)
 */
export function useWindowMotion<T extends HTMLElement>(root: RefObject<T | null>, expanded: boolean): void {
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
