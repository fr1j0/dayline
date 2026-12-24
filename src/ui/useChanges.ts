import { createContext, use, useEffect, useRef, useState } from 'react'
import { MOTION } from './motion'

/** How long a change stays marked once it can be seen, before it fades. */
export const HOLD_MS = 4000

/** What a panel shows, by name: a figure, a cell of a chart, a row. */
export type Shown = Record<string, string | number>
/** What changed, and what it was; null for what was not there. */
export type Was = ReadonlyMap<string, string | number | null>
const NO_CHANGE: Was = new Map()
/** What changed in the panel around: its charts and rows mark theirs by it. */
export const Marks = createContext(NO_CHANGE)
export const useMarks = (): Was => use(Marks)

const same = (a: Shown, b: Shown) => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
}

/** What differs from what was first seen: a value already marked keeps its first one, and one that is back to it is no change. The same map when that is as it was. */
function changes(before: Shown, now: Shown, marked: Was): Was {
  const out = new Map<string, string | number | null>()
  for (const [key, value] of Object.entries(now)) {
    const first = marked.has(key) ? marked.get(key)! : key in before ? before[key] : null
    if (first !== value) out.set(key, first)
  }
  return out.size === marked.size && [...out].every(([k, v]) => marked.has(k) && before[k] === now[k] && marked.get(k) === v) ? marked : out
}

/**
 * What changed by itself in a panel, to mark it: held for a while, then faded, then forgotten. The time runs only while
 * the panel is on screen and the window is the one in use, so nothing changes unseen. `of` is what the user chose to
 * see (repositories, a filter): what changes with it is no news.
 */
export function useChanges<E extends HTMLElement = HTMLElement>(shown: Shown, of: string) {
  const ref = useRef<E>(null)
  const [state, setState] = useState({ shown, of, was: NO_CHANGE, fading: false })
  let now = state
  if (state.of !== of) now = { shown, of, was: NO_CHANGE, fading: false }
  else if (!same(state.shown, shown)) {
    const was = changes(state.shown, shown, state.was)
    now = { shown, of, was, fading: was === state.was && state.fading }
  }
  if (now !== state) setState(now)

  const { was, fading } = now
  useEffect(() => {
    if (was.size === 0) return
    if (fading) {
      const done = setTimeout(() => setState((s) => ({ ...s, was: NO_CHANGE, fading: false })), MOTION.glow)
      return () => clearTimeout(done)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let onScreen = typeof IntersectionObserver === 'undefined'
    const run = () => {
      clearTimeout(timer)
      if (onScreen && document.hasFocus()) timer = setTimeout(() => setState((s) => ({ ...s, fading: true })), HOLD_MS)
    }
    const observer = onScreen ? null : new IntersectionObserver((entries) => { onScreen = entries[entries.length - 1].isIntersecting; run() }, { threshold: 0.5 })
    if (ref.current) observer?.observe(ref.current)
    run()
    window.addEventListener('focus', run)
    window.addEventListener('blur', run)
    return () => {
      clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('focus', run)
      window.removeEventListener('blur', run)
    }
  }, [was, fading])
  return { ref, was, fading }
}
