import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

/** A row, and the head less the last row's hairline, which the panel's edge covers. */
const [ROW, HEAD] = [37, 28]

/**
 * A Metrics table that shows `shown` rows, whole, and scrolls the rest under its fixed head. While there is more it can be
 * focused and scrolled with the keyboard, and a slim mark at its side shows where it stands: drawn over the rows, so it
 * takes no space, as native bars would. With no more rows than that it is a plain table.
 *
 * To `fill` a panel it shows as many more as fit in the room it is given, and shares what is left over, less than a row,
 * between them. It lies over that room, so its rows never decide the height it is measured by.
 */
export function ScrollRows({ label, className, count, shown, fill = false, order, children }: {
  label: string; className: string; count: number; shown: number; fill?: boolean
  /** What decides the rows' order; the list goes back to its top when it changes. */
  order: string
  /** The head and the rows; where they fill, each as tall as `height` says of its place, or as it is. */
  children: ReactNode | ((height: (row: number) => number | undefined) => ReactNode)
}) {
  const room = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLElement>(null)
  const [tall, setTall] = useState(0)
  useLayoutEffect(() => {
    const el = room.current
    if (!el) return
    const measure = () => setTall(Math.round(el.getBoundingClientRect().height))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    // In the same frame, so a window being resized never shows a row cut.
    const observer = new ResizeObserver(() => flushSync(measure))
    observer.observe(el)
    return () => observer.disconnect()
  }, [fill])

  const fit = Math.max(shown, Math.floor((tall - HEAD) / ROW))
  const over = Math.max(0, tall - HEAD - fit * ROW)
  const scrolls = count > fit
  // Whole pixels, the same again every `fit` rows: any that many in a row fill the room, wherever the list is scrolled to.
  const height = (row: number) => (
    tall > 0 && count >= fit ? ROW + Math.floor(over / fit) + (row % fit < over % fit ? 1 : 0) : undefined)

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    // Set on the element directly, so scrolling never re-renders.
    const place = () => {
      if (!mark.current || el.scrollHeight === 0) return
      const head = el.querySelector('thead')?.offsetHeight ?? 0
      const track = el.clientHeight - head - 8
      const long = Math.max(16, (track * (el.clientHeight - head)) / (el.scrollHeight - head))
      const past = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
      mark.current.style.height = `${long}px`
      mark.current.style.top = `${head + 4 + Math.min(1, Math.max(0, past)) * (track - long)}px`
    }
    place()
    el.addEventListener('scroll', place, { passive: true })
    return () => el.removeEventListener('scroll', place)
  }, [scrolls, count, tall])

  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = 0 }, [order])

  const table = <table className={`mt-table ${className}`}>{typeof children === 'function' ? children(height) : children}</table>
  const list = scrolls
    ? (
      <div className="mt-rows">
        <div ref={scroller} className="mt-rows-in" role="group" aria-label={label} tabIndex={0} style={{ '--shown': fit } as CSSProperties}>{table}</div>
        <i ref={mark} className="mt-rows-mark" aria-hidden="true" />
      </div>
    )
    : table
  return fill ? <div className="mt-fill" ref={room}>{list}</div> : list
}
