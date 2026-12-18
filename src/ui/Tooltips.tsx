import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** How long the pointer rests on an element before its hint shows; the system's own wait is about a second. */
export const TIP_DELAY = 500
/** The hint's distance from its element, and its least distance from the window's edges. */
const GAP = 4
const EDGE = 8

type Tip = { text: string; rect: DOMRect }

/**
 * Dayline's own hover hint, in place of the system's grey tooltip. Elements keep their `title` (screen readers, tests
 * and every caller stay as they are); while the pointer is on one, its `title` is held aside, so the system shows
 * nothing, and after a short rest a styled hint shows under it (over it when there is no room below), kept inside the
 * window. A press, a key, a scroll or leaving the element hides it and gives the `title` back.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let target: HTMLElement | null = null
    let text = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    // React may set the title again while the pointer is on the element (a button that says what a click will do):
    // take the new words, and keep the system's tooltip away.
    const watch = new MutationObserver(() => {
      if (!target) return
      const next = target.getAttribute('title')
      if (next === null) return
      text = next
      target.removeAttribute('title')
      setTip((t) => (t ? { ...t, text } : t))
    })

    const release = () => {
      clearTimeout(timer)
      watch.disconnect()
      if (target && !target.hasAttribute('title')) target.setAttribute('title', text)
      target = null
      setTip(null)
    }
    const hide = () => { clearTimeout(timer); setTip(null) }

    const over = (e: MouseEvent) => {
      const from = e.target instanceof Element ? e.target : null
      const el = from?.closest<HTMLElement>('[title]') ?? null
      if (!el) {
        if (target && from && target.contains(from)) return
        release()
        return
      }
      if (el === target) return
      const words = el.getAttribute('title')
      release()
      if (!words) return
      target = el
      text = words
      el.removeAttribute('title')
      watch.observe(el, { attributes: true, attributeFilter: ['title'] })
      timer = setTimeout(() => {
        if (target !== el || !el.isConnected) return
        setTip({ text, rect: el.getBoundingClientRect() })
      }, TIP_DELAY)
    }
    const out = (e: MouseEvent) => {
      if (!target) return
      const to = e.relatedTarget instanceof Node ? e.relatedTarget : null
      if (!to || !target.contains(to)) release()
    }

    document.addEventListener('mouseover', over)
    document.addEventListener('mouseout', out)
    document.addEventListener('mousedown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('scroll', release, true)
    window.addEventListener('blur', release)
    return () => {
      release()
      document.removeEventListener('mouseover', over)
      document.removeEventListener('mouseout', out)
      document.removeEventListener('mousedown', hide, true)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('scroll', release, true)
      window.removeEventListener('blur', release)
    }
  }, [])

  // Under the element, centred on it; over it when the window has no room below; never past the window's edges.
  useLayoutEffect(() => {
    const el = box.current
    if (!tip || !el) return
    const { width, height } = el.getBoundingClientRect()
    const { rect } = tip
    const below = rect.bottom + GAP
    const top = below + height + EDGE <= window.innerHeight ? below : Math.max(EDGE, rect.top - GAP - height)
    const centred = rect.left + rect.width / 2 - width / 2
    const left = Math.min(Math.max(EDGE, centred), Math.max(EDGE, window.innerWidth - EDGE - width))
    el.style.top = `${Math.round(top)}px`
    el.style.left = `${Math.round(left)}px`
    el.style.visibility = 'visible'
  }, [tip])

  if (!tip) return null
  return <div ref={box} className="tip" role="tooltip" aria-hidden="true" style={{ visibility: 'hidden' }}>{tip.text}</div>
}
