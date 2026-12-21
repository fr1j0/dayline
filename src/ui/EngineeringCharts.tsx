import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { AgeBucket, WeekBar } from '../rules/engineering'

/** One character of the 11px monospace the charts are lettered in, a little over. */
const CHAR = 6.7
/** The width drawn before the chart has been measured. */
const FIRST_WIDTH = 540
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/** The chart's own width, followed as the window changes, so its lettering is never stretched or shrunk. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(FIRST_WIDTH)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => { if (el.clientWidth > 0) setWidth(el.clientWidth) }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

/** A drawing and, for a screen reader, the table of its values; `draw` is given the width there is. */
export function Chart({ height, table, draw }: { height: number; table: ReactNode; draw(width: number): ReactNode }) {
  const [ref, width] = useWidth()
  return (
    <div className="mt-chart" ref={ref}>
      <svg className="mt-svg" width="100%" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">{draw(width)}</svg>
      {table}
    </div>
  )
}

/** The whole-number marks of a count scale: at most four steps of 1, 2 or 5 (tens, hundreds), three at least. */
function countTicks(max: number): number[] {
  for (let size = 1; ; size *= 10) {
    for (const m of [1, 2, 5]) {
      const step = m * size
      if (max <= 4 * step) return Array.from({ length: Math.max(3, Math.ceil(max / step)) + 1 }, (_, i) => i * step)
    }
  }
}

export const weekLabel = (w: WeekBar) => (w.now ? 'This week' : w.label)

interface Column { key: string; label: string; tone?: string; parts: { n: number; tone: string }[] }

/** Stacked columns over a whole-number scale: what the age and the weekly charts share. */
function Columns({ width, height, columns, top = 20, under }: {
  width: number; height: number; columns: Column[]
  /** Where the scale's highest line sits: room above it for the totals, and for what `under` letters. */
  top?: number
  /** Drawn behind, given where a column starts (or, past the last, ends) and the plot's bottom. */
  under?(start: (i: number) => number, bottom: number): ReactNode
}) {
  const [left, right, bottom] = [40, width - 16, height - 32]
  const ticks = countTicks(Math.max(...columns.map((c) => sum(c.parts.map((p) => p.n)))))
  const h = (n: number) => (n / ticks[ticks.length - 1]) * (bottom - top)
  const slot = (right - left) / columns.length
  const start = (i: number) => left + i * slot
  return (
    <>
      {under?.(start, bottom)}
      {ticks.map((t) => (
        <g key={t}>
          <line className="mt-grid-line" x1={left} x2={right} y1={bottom - h(t)} y2={bottom - h(t)} />
          <text className="mt-scale" x={left - 8} y={bottom - h(t) + 4} textAnchor="end">{t}</text>
        </g>
      ))}
      {columns.map((c, i) => {
        const middle = start(i) + slot / 2
        const total = sum(c.parts.map((p) => p.n))
        let y = bottom
        return (
          <g key={c.key}>
            {c.parts.filter((p) => p.n > 0).map((p) => {
              // One of hundreds still shows: a part is never under 4px, 1px on each side keeping stacked parts apart.
              const tall = Math.max(4, h(p.n))
              y -= tall
              return <rect key={p.tone} className={p.tone} x={middle - 22} y={y + 1} width={44} height={tall - 2} rx={Math.min(3, (tall - 2) / 2)} />
            })}
            <text className="mt-total" x={middle} y={y - 5} textAnchor="middle">{total}</text>
            <text className={c.tone ? `mt-tick ${c.tone}` : 'mt-tick'} x={middle} y={bottom + 16} textAnchor="middle">{c.label}</text>
          </g>
        )
      })}
    </>
  )
}

/** The values of a stacked chart: pull requests and issues per row. */
function CountTable({ caption, first, rows }: { caption: string; first: string; rows: { label: string; pulls: number; issues: number }[] }) {
  return (
    <table className="vh">
      <caption>{caption}</caption>
      <thead><tr><th scope="col">{first}</th><th scope="col">Pull requests</th><th scope="col">Issues</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.pulls}</td><td>{r.issues}</td></tr>)}</tbody>
    </table>
  )
}

/** Your open work by the time since anything happened on it; from a week on it is stale, on a pale amber area. */
export function AgeChart({ buckets }: { buckets: AgeBucket[] }) {
  if (buckets.every((b) => b.pulls + b.issues === 0)) return <p className="mt-none">Nothing open on you</p>
  const height = 190
  const firstStale = buckets.findIndex((b) => b.stale)
  const columns = buckets.map((b): Column => ({
    key: b.label, label: b.label, tone: b.stale ? 'stale' : undefined,
    parts: [{ n: b.pulls, tone: 'pr' }, { n: b.issues, tone: 'issue' }],
  }))
  return (
    <Chart
      height={height}
      draw={(width) => (
        <Columns
          width={width} height={height} columns={columns} top={36}
          under={(start, bottom) => (
            <>
              <rect className="mt-stale" x={start(firstStale)} y={8} width={start(buckets.length) - start(firstStale)} height={bottom - 8} />
              {/* Over the highest total a column can carry, so the two never meet. */}
              <text className="mt-mark stale" x={start(firstStale) + 6} y={20}>stale</text>
            </>
          )}
        />
      )}
      table={<CountTable caption="Open work by age" first="Since last activity" rows={buckets} />}
    />
  )
}

/** What you finished in each of the five weeks, pull requests under issues; this week is still running. */
export function WeeksChart({ weeks }: { weeks: WeekBar[] }) {
  if (weeks.every((w) => w.pulls + w.issues === 0)) return <p className="mt-none">Nothing finished in the last 5 weeks</p>
  const height = 176
  const columns = weeks.map((w): Column => ({
    key: w.start, label: w.now ? 'so far' : w.label, tone: w.now ? 'now' : undefined,
    parts: [{ n: w.pulls, tone: 'pr' }, { n: w.issues, tone: 'issue' }],
  }))
  return (
    <Chart
      height={height}
      draw={(width) => <Columns width={width} height={height} columns={columns} />}
      table={<CountTable caption="Finished per week" first="Week" rows={weeks.map((w) => ({ ...w, label: w.now ? 'This week so far' : w.label }))} />}
    />
  )
}

const STRIP_HEIGHT = 48
/** Where the strip's bars stand, and the most they rise. */
const STRIP_BASE = 34
const STRIP_RISE = 20

/** What a week's bar stands for: its size, and its lettering in full and, where five of those do not fit, in short. */
export interface StripWeek { value: number; full: string; short: string }

/**
 * Five small weekly bars under a figure of the strip, the value above and the week below; the week the figure is about in
 * the accent. A week of nothing is a thin stub.
 */
export function StripWeeks({ title, weeks, values, shown }: {
  title: string; weeks: WeekBar[]; values: StripWeek[]
  /** The week the figure above is about; -1 when it is about none. */
  shown: number
}) {
  const max = Math.max(...values.map((v) => v.value))
  return (
    <Chart
      height={STRIP_HEIGHT}
      draw={(width) => {
        const gap = 8
        const step = (width + gap) / weeks.length
        const bar = step - gap
        const fits = values.every((v) => v.full.length * CHAR <= step - 4)
        return weeks.map((w, i) => {
          const h = max > 0 ? Math.max(2, (values[i].value / max) * STRIP_RISE) : 2
          const middle = i * step + bar / 2
          return (
            <g key={w.start} className={i === shown ? 'shown' : undefined}>
              <rect className="mt-week" x={i * step} y={STRIP_BASE - h} width={bar} height={h} rx={Math.min(2, h / 2)} />
              <text className="mt-week-v" x={middle} y={STRIP_BASE - h - 3} textAnchor="middle">{fits ? values[i].full : values[i].short}</text>
              <text className="mt-week-l" x={middle} y={STRIP_HEIGHT - 2} textAnchor="middle">{w.label}</text>
            </g>
          )
        })
      }}
      table={(
        <table className="vh">
          <caption>{title} per week</caption>
          <tbody>{weeks.map((w, i) => <tr key={w.start}><th scope="row">{weekLabel(w)}</th><td>{values[i].full === '–' ? 'none' : values[i].full}</td></tr>)}</tbody>
        </table>
      )}
    />
  )
}

/** Your open work as one bar, the stale part in amber. */
export function StripSplit({ active, stale }: { active: number; stale: number }) {
  return (
    <Chart
      height={STRIP_HEIGHT}
      draw={(width) => {
        const gap = active > 0 && stale > 0 ? 2 : 0
        // One of many still shows.
        const amber = stale === 0 ? 0 : active === 0 ? width : Math.min(width - 6, Math.max(4, ((width - gap) * stale) / (active + stale)))
        const muted = width - gap - amber
        const at = { y: STRIP_BASE - STRIP_RISE, height: STRIP_RISE, rx: 2 }
        return (
          <>
            {active > 0 && <rect className="mt-week" x={0} width={muted} {...at} />}
            {stale > 0 && <rect className="mt-week-stale" x={width - amber} width={amber} {...at} />}
            <text className="mt-week-l" x={0} y={STRIP_HEIGHT - 2}>{active} active</text>
          </>
        )
      }}
      table={<p className="vh">{active} active, {stale} stale</p>}
    />
  )
}
