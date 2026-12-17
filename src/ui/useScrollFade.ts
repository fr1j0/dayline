import { useCallback } from 'react'

/** Within this many pixels of an end, there is nothing more that way. */
const SLACK = 2

/**
 * For a scroller with its native bar hidden: keeps `more-above` / `more-below` (or, sideways,
 * `more-left` / `more-right`) on the element while content lies past that edge, so the CSS can fade
 * that edge. It takes no space, unlike a scroll bar, so nothing shifts when overflow starts or ends.
 * The classes are set on the element directly, so scrolling never re-renders.
 */
export function useScrollFade<T extends HTMLElement>(axis: 'x' | 'y' = 'y') {
  return useCallback((el: T | null) => {
    if (!el) return
    const [before, after] = axis === 'y' ? ['more-above', 'more-below'] : ['more-left', 'more-right']
    const update = () => {
      const [pos, size, view] = axis === 'y'
        ? [el.scrollTop, el.scrollHeight, el.clientHeight]
        : [el.scrollLeft, el.scrollWidth, el.clientWidth]
      el.classList.toggle(before, pos > SLACK)
      el.classList.toggle(after, pos + view < size - SLACK)
    }
    el.addEventListener('scroll', update, { passive: true })
    // The content can grow or shrink without a scroll (a group folds, a day loads) or be swapped for
    // another view; each new child is watched too.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    const watch = () => {
      sizes?.disconnect()
      sizes?.observe(el)
      for (const child of el.children) sizes?.observe(child)
      update()
    }
    const swaps = new MutationObserver(watch)
    swaps.observe(el, { childList: true })
    watch()
    return () => {
      el.removeEventListener('scroll', update)
      sizes?.disconnect()
      swaps.disconnect()
    }
  }, [axis])
}
