import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'

/**
 * A Metrics table that shows `shown` rows, whole, and scrolls the rest under its fixed head. While there is more it can be
 * focused and scrolled with the keyboard, and a slim mark at its side shows where it stands: drawn over the rows, so it
 * takes no space, as native bars would. With no more rows than that it is a plain table.
 */
export function ScrollRows({ label, className, count, shown, order, children }: {
  label: string; className: string; count: number; shown: number
  /** What decides the rows' order; the list goes back to its top when it changes. */
  order: string
  children: ReactNode
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLElement>(null)
  const scrolls = count > shown
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    // Set on the element directly, so scrolling never re-renders.
    const place = () => {
      if (!mark.current || el.scrollHeight === 0) return
      const head = el.querySelector('thead')?.offsetHeight ?? 0
      const track = el.clientHeight - head - 8
      const tall = Math.max(16, (track * (el.clientHeight - head)) / (el.scrollHeight - head))
      const past = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
      mark.current.style.height = `${tall}px`
      mark.current.style.top = `${head + 4 + Math.min(1, Math.max(0, past)) * (track - tall)}px`
    }
    place()
    el.addEventListener('scroll', place, { passive: true })
    return () => el.removeEventListener('scroll', place)
  }, [scrolls, count])

  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = 0 }, [order])

  const table = <table className={`mt-table ${className}`}>{children}</table>
  if (!scrolls) return table
  return (
    <div className="mt-rows">
      <div ref={scroller} className="mt-rows-in" role="group" aria-label={label} tabIndex={0} style={{ '--shown': shown } as CSSProperties}>{table}</div>
      <i ref={mark} className="mt-rows-mark" aria-hidden="true" />
    </div>
  )
}
