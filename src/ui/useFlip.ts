import { useLayoutEffect, useRef, type RefObject } from 'react'
import { flipPlan, FLIP_CAP, type Box } from '../rules/flip'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'

export interface FlipOptions {
  /** How many may animate at once; the rest snap. */
  cap?: number
  /** The refresh the elements came from: a new one moves them the calm way (below). */
  refreshId?: string | null
  /** How long the slide takes. */
  moveMs?: number
  /** An arriving element's first frame and a leaving one's last; a scale under 1 pops or shrinks. */
  enterFrom?: Keyframe
  leaveTo?: Keyframe
}

/** A refresh that has more than this many come or go moves nothing: that many at once is no longer easy to follow. */
const REFRESH_CAP = 8

/** `tint` is the column's whose colour it takes, read while it is still there. */
interface Seen { el: HTMLElement; box: Box; clip: Box | null; tint?: string }

/** Marks a group's heading among the ids: it moves with the cards after a refresh, and is not one of them. */
const HEAD = 'head:'

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** Every `[data-flip]` element under `root`, by its id, with where it sits and what clips it; `heads` too, if asked. */
function measure(root: HTMLElement | null, heads: boolean): Map<string, Seen> {
  const seen = new Map<string, Seen>()
  for (const el of root?.querySelectorAll<HTMLElement>(heads ? '[data-flip], [data-flip-head]' : '[data-flip]') ?? []) {
    const clipper = el.parentElement?.closest('[data-flip-clip]')
    seen.set(el.dataset.flip ?? `${HEAD}${el.dataset.flipHead}`, {
      el, box: boxOf(el), clip: clipper ? boxOf(clipper) : null, tint: el.closest<HTMLElement>('[data-tint]')?.dataset.tint,
    })
  }
  return seen
}

/**
 * A stand-in for an element that has left: a copy of it, laid over `host` where the element was, inert and
 * hidden from assistive tech, cut to what its scroller showed. Null when none of it showed. `at` is the host's
 * rect; pass it when laying several ghosts, so the host is measured once.
 */
export function ghostOf(
  el: HTMLElement, box: Box, clip: Box | null, host: HTMLElement, at: Box = host.getBoundingClientRect(),
): HTMLElement | null {
  const top = clip ? Math.max(clip.top - box.top, 0) : 0
  const bottom = clip ? Math.max(box.top + box.height - (clip.top + clip.height), 0) : 0
  const left = clip ? Math.max(clip.left - box.left, 0) : 0
  const right = clip ? Math.max(box.left + box.width - (clip.left + clip.width), 0) : 0
  if (clip && (top + bottom >= box.height || left + right >= box.width)) return null
  const ghost = el.cloneNode(true) as HTMLElement
  for (const node of [ghost, ...ghost.querySelectorAll<HTMLElement>('[id], [data-flip]')]) {
    node.removeAttribute('id')
    node.removeAttribute('data-flip')
  }
  ghost.setAttribute('data-flip-ghost', '')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  Object.assign(ghost.style, {
    position: 'absolute', margin: '0', pointerEvents: 'none', zIndex: '1', boxSizing: 'border-box',
    left: `${box.left - at.left}px`, top: `${box.top - at.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    clipPath: top || bottom || left || right ? `inset(${top}px ${right}px ${bottom}px ${left}px)` : '',
  })
  host.appendChild(ghost)
  return ghost
}

/** Plays `frames` on a ghost, then takes it away. */
export function fadeGhost(ghost: HTMLElement, frames: Keyframe[], duration: number): void {
  const anim = ghost.animate(frames, { duration, easing: EASE, fill: 'forwards' })
  anim.onfinish = () => ghost.remove()
  anim.oncancel = () => ghost.remove()
}

/**
 * FLIP for the `[data-flip="<id>"]` elements under `root` whenever `layoutKey` changes (filters, the view,
 * the size): staying elements slide from their old place to their new one, leaving ones fade out where they
 * were (from a ghost, as React has already removed them), arriving ones fade in. Only transform and opacity
 * move. Past `cap` the rest snap; under reduced motion all of it does. The old places are read during the
 * render that brings the new key, before React touches the DOM.
 *
 * A new `refreshId` under the same `layoutKey` moves them the calm way, as nobody asked for it: nothing crosses
 * sideways. What left its column fades out first, then the others close the gap and what arrived fades in.
 */
export function useFlip<T extends HTMLElement>(root: RefObject<T | null>, layoutKey: string, options: FlipOptions = {}): void {
  const key = useRef(layoutKey)
  const { refreshId } = options
  const refresh = useRef(refreshId)
  const before = useRef<{ seen: Map<string, Seen>; calm: boolean } | null>(null)
  if (key.current !== layoutKey || refresh.current !== refreshId) {
    const calm = key.current === layoutKey
    key.current = layoutKey
    refresh.current = refreshId
    before.current = reducedMotion() ? null : { seen: measure(root.current, calm), calm }
  }
  const { cap = FLIP_CAP, moveMs = MOTION.slow } = options
  const enterFrom = options.enterFrom ?? { opacity: 0, transform: 'scale(.98)' }
  const leaveTo = options.leaveTo ?? { opacity: 0, transform: 'scale(.98)' }

  useLayoutEffect(() => {
    const last = before.current
    before.current = null
    const host = root.current
    if (!last || !host || !canAnimate(host)) return
    const { seen: was, calm } = last
    const now = measure(host, calm)
    const plan = flipPlan(
      new Map([...was].map(([id, s]) => [id, s.box])), new Map([...now].map(([id, s]) => [id, s.box])), cap, calm,
    )
    if (calm && new Set([...plan.leave, ...plan.enter].filter((id) => !id.startsWith(HEAD))).size > REFRESH_CAP) return
    // What stays waits, on a refresh, for what leaves to have faded.
    const delay = calm && plan.leave.length > 0 ? MOTION.med : 0
    const timing = { delay, easing: EASE, fill: 'backwards' as const }
    for (const { id, dx, dy } of plan.moves) {
      const { el } = now.get(id)!
      const anim = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: moveMs, ...timing })
      // Its group is already the size it ends at, and would cut a card still on its way there.
      const fold = calm ? el.closest<HTMLElement>('.collapse.open > .collapse-in') : null
      if (!fold) continue
      fold.style.overflow = 'visible'
      anim.onfinish = anim.oncancel = () => { fold.style.overflow = '' }
    }
    const at = plan.leave.length ? boxOf(host) : null
    for (const id of plan.leave) {
      const { el, box, clip, tint } = was.get(id)!
      const ghost = ghostOf(el, box, clip, host, at!)
      if (ghost && tint) ghost.dataset.tint = tint
      if (ghost) fadeGhost(ghost, calm ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: 'none' }, leaveTo], MOTION.med)
    }
    for (const id of plan.enter) {
      now.get(id)!.el.animate(calm ? [{ opacity: 0 }, { opacity: 1 }] : [enterFrom, { opacity: 1, transform: 'none' }], { duration: MOTION.med, ...timing })
    }
  // The other options are fixed per caller; only a new layout or refresh animates.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, refreshId])
}
