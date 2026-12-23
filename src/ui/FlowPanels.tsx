import { useId, type CSSProperties, type ReactNode } from 'react'

/** One measure of the strip: what it is, its definition, the number and its change, a line of context, and its chart. */
export function Cell({ title, definition, value, badge, chart, children }: {
  title: string; definition: string; value: string; badge?: ReactNode; chart?: ReactNode; children: ReactNode
}) {
  const id = useId()
  return (
    <div className="mt-cell" role="group" aria-labelledby={id}>
      <div className="mt-cell-h"><h2 id={id}>{title}</h2><span className="mt-def">{definition}</span></div>
      <div className="mt-big"><span className="mt-n">{value}</span>{badge}</div>
      <p className="mt-ctx">{children}</p>
      {chart}
    </div>
  )
}

/** A figure within a line of words. */
export const fig = (text: string | number) => <b className="mt-fig">{text}</b>

/** `count`: how many rows the panel's list has, beside its title; left out when it has none. `more`: the list was cut short, so there are more than that. `tool`: a control at the title line's end. `held`: the height of the chart it keeps room for, drawn or not. `strong`: the aside says something about what is pointed at. */
export function Panel({ title, aside, count = 0, more = false, wide = false, held = null, strong = false, tool, children }: {
  title: string; aside?: ReactNode; count?: number; more?: boolean; wide?: boolean; held?: number | null; strong?: boolean; tool?: ReactNode; children: ReactNode
}) {
  const id = useId()
  return (
    <section className={`mt-panel ${wide ? 'mt-wide' : 'mt-half'}${held === null ? '' : ' mt-held'}`} aria-labelledby={id} style={held === null ? undefined : { '--held': `${held}px` } as CSSProperties}>
      <div className="mt-panel-h"><h2 id={id}>{title}</h2>{count > 0 && <span className="mt-count">{count}{more && '+'}</span>}{aside && <span className={strong ? 'mt-aside on' : 'mt-aside'}>{aside}</span>}{tool}</div>
      {children}
    </section>
  )
}
