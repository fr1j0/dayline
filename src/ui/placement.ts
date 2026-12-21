import { useLayoutEffect, type RefObject } from 'react'

/** Kept between a popover and the window's sides. */
export const POP_MARGIN = 8

export interface Edges { left: number; top: number; right: number; bottom: number }
export interface Placement {
  /** Where the popover goes, in the window's coordinates. */
  left: number
  top: number
  /** Which edge of the trigger it lines up with, and which side it opens on (for its transform origin). */
  x: 'start' | 'end'
  y: 'below' | 'above'
  /** Set only when it fits on neither side: the room on the side it takes, which it scrolls within. */
  maxHeight: number | null
}

/**
 * Where a popover opens: on the trigger's start edge, below it (or above, if asked). It flips to the end edge when
 * the start edge would run off the window, and to the other side when the window can't fit it on the first; when
 * neither side fits it takes the roomier one and its height is capped to that room, so it never covers its
 * trigger. Last, it is clamped inside the window, `POP_MARGIN` from each side.
 */
export function placePopover(
  trigger: Edges, pop: { width: number; height: number }, view: { width: number; height: number },
  { gap = 6, prefer = 'below' }: { gap?: number; prefer?: 'below' | 'above' } = {},
): Placement {
  const m = POP_MARGIN
  let x: Placement['x'] = 'start'
  let left = trigger.left
  if (left + pop.width > view.width - m && trigger.right - pop.width >= m) {
    x = 'end'
    left = trigger.right - pop.width
  }
  left = Math.max(m, Math.min(left, view.width - m - pop.width))

  const room = { below: view.height - m - (trigger.bottom + gap), above: trigger.top - gap - m }
  const other = prefer === 'below' ? 'above' : 'below'
  const y = room[prefer] >= pop.height ? prefer
    : room[other] >= pop.height ? other
    : room[prefer] >= room[other] ? prefer : other
  const maxHeight = room[y] >= pop.height ? null : Math.max(0, room[y])
  const height = maxHeight ?? pop.height
  const top = y === 'below' ? trigger.bottom + gap : trigger.top - gap - height
  return { left, top: Math.max(m, top), x, y, maxHeight }
}

/** Where an element's box starts, whatever scale its opening motion has it at. */
function landing(el: HTMLElement): { left: number; top: number } {
  const motion = el.style.animation
  el.style.animation = 'none'
  const { left, top } = el.getBoundingClientRect()
  el.style.animation = motion
  return { left, top }
}

/**
 * Places an open popover with `placePopover`, against its trigger: the popover's positioned parent, which wraps
 * the button (or, for a saved view's menu, the chip; for the suggestions, the command bar). It places again when
 * the window or the popover's own size changes (the week's note landing, say). Absent layout (jsdom), it leaves
 * the stylesheet's position alone. A popover fixed to the window, so that nothing it opens in cuts it, has its parent
 * element for trigger and follows it when the page scrolls.
 */
export function usePopoverPlacement(
  pop: RefObject<HTMLElement | null>, open: boolean, options: { gap?: number; prefer?: 'below' | 'above' } = {},
) {
  const { gap, prefer } = options
  useLayoutEffect(() => {
    const el = pop.current
    if (!open || !el) return
    const place = () => {
      const fixed = getComputedStyle(el).position === 'fixed'
      const parent = fixed ? el.parentElement : el.offsetParent
      if (!(parent instanceof HTMLElement)) return
      // Measured at its natural height: a cap from an earlier placement must not decide the next.
      el.style.maxHeight = ''
      const at = placePopover(
        parent.getBoundingClientRect(), { width: el.offsetWidth, height: el.offsetHeight },
        { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }, { gap, prefer },
      )
      // What a fixed one is placed from is the window, but in WebKit the size container around it: ask where it lands.
      if (fixed) Object.assign(el.style, { left: '0px', top: '0px' })
      const origin = fixed ? landing(el) : parent.getBoundingClientRect()
      Object.assign(el.style, {
        left: `${at.left - origin.left - (fixed ? 0 : parent.clientLeft)}px`, top: `${at.top - origin.top - (fixed ? 0 : parent.clientTop)}px`,
        right: 'auto', bottom: 'auto', maxHeight: at.maxHeight === null ? '' : `${at.maxHeight}px`,
      })
      el.dataset.popX = at.x
      el.dataset.popY = at.y
    }
    place()
    window.addEventListener('resize', place)
    const follow = (e: Event) => { if (!el.contains(e.target as Node) && getComputedStyle(el).position === 'fixed') place() }
    window.addEventListener('scroll', follow, true)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    observer?.observe(el)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', follow, true)
      observer?.disconnect()
    }
  }, [pop, open, gap, prefer])
}
