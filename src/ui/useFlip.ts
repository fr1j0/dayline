import { useLayoutEffect, useRef, type RefObject } from 'react'
import { flipPlan, FLIP_CAP, type Box } from '../rules/flip'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'

export interface FlipOptions {
  /** How many may animate at once; the rest snap. */
  cap?: number
  /** How long the slide takes. */
  moveMs?: number
  /** An arriving element's first frame and a leaving one's last; a scale under 1 pops or shrinks. */
  enterFrom?: Keyframe
  leaveTo?: Keyframe
}

interface Seen { el: HTMLElement; box: Box; clip: Box | null }

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** Every `[data-flip]` element under `root`, by its id, with where it sits and what clips it. */
function measure(root: HTMLElement | null): Map<string, Seen> {
  const seen = new Map<string, Seen>()
  for (const el of root?.querySelectorAll<HTMLElement>('[data-flip]') ?? []) {
    const clipper = el.parentElement?.closest('[data-flip-clip]')
    seen.set(el.dataset.flip!, { el, box: boxOf(el), clip: clipper ? boxOf(clipper) : null })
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
 */
export function useFlip<T extends HTMLElement>(root: RefObject<T | null>, layoutKey: string, options: FlipOptions = {}): void {
  const key = useRef(layoutKey)
  const before = useRef<Map<string, Seen> | null>(null)
  if (key.current !== layoutKey) {
    key.current = layoutKey
    before.current = reducedMotion() ? null : measure(root.current)
  }
  const { cap = FLIP_CAP, moveMs = MOTION.slow } = options
  const enterFrom = options.enterFrom ?? { opacity: 0, transform: 'scale(.98)' }
  const leaveTo = options.leaveTo ?? { opacity: 0, transform: 'scale(.98)' }

  useLayoutEffect(() => {
    const was = before.current
    before.current = null
    const host = root.current
    if (!was || !host || !canAnimate(host)) return
    const now = measure(host)
    const plan = flipPlan(
      new Map([...was].map(([id, s]) => [id, s.box])), new Map([...now].map(([id, s]) => [id, s.box])), cap,
    )
    for (const { id, dx, dy } of plan.moves) {
      now.get(id)!.el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: moveMs, easing: EASE },
      )
    }
    const at = plan.leave.length ? boxOf(host) : null
    for (const id of plan.leave) {
      const { el, box, clip } = was.get(id)!
      const ghost = ghostOf(el, box, clip, host, at!)
      if (ghost) fadeGhost(ghost, [{ opacity: 1, transform: 'none' }, leaveTo], MOTION.med)
    }
    for (const id of plan.enter) {
      now.get(id)!.el.animate([enterFrom, { opacity: 1, transform: 'none' }], { duration: MOTION.med, easing: EASE })
    }
  // The options are fixed per caller; only a new layout animates.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey])
}
