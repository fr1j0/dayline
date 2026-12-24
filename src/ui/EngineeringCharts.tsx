import { flushSync } from 'react-dom'
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { AgeBucket, WeekBar } from '../rules/engineering'
import { useMarks } from './useChanges'

/** One character of the 11px monospace the charts are lettered in, a little over. */
const CHAR = 6.7
/** The width drawn before the chart has been measured. */
const FIRST_WIDTH = 540
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/**
 * The room the page gives a chart, followed as the window changes, so its lettering is never stretched or shrunk. The
 * drawing lies over that room and takes none itself, so what is drawn never changes what is measured.
 */
function useRoom(height: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: FIRST_WIDTH, height })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const [width, tall] = [el.clientWidth, el.clientHeight || height]
      if (width > 0) setRoom((r) => (r.width === width && r.height === tall ? r : { width, height: tall }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    // Drawn in the same frame, so a window being resized never shows a drawing of the size before.
    const observer = new ResizeObserver(() => flushSync(measure))
    observer.observe(el)
    return () => observer.disconnect()
  }, [height])
  return [ref, room] as const
}

/**
 * A drawing and, for a screen reader, its values; `draw` is given the room there is. `height` is what it takes where the
 * page does not set it. The values sit in a clipped box: a table itself takes no height, and would hang below the page.
 */
export function Chart({ height, values, draw }: { height: number; values: ReactNode; draw(width: number, height: number): ReactNode }) {
  const [ref, room] = useRoom(height)
  return (
    <div className="mt-chart" ref={ref} style={{ '--tall': `${height}px` } as CSSProperties}>
      <svg className="mt-svg" width={room.width} height={room.height} viewBox={`0 0 ${room.width} ${room.height}`} aria-hidden="true">{draw(room.width, room.height)}</svg>
      <div className="vh">{values}</div>
    </div>
  )
}

/** The whole-number marks of a count scale: at most `most` steps of 1, 2 or 5 (tens, hundreds), three at least where so many fit. */
function countTicks(max: number, most: number): number[] {
  for (let size = 1; ; size *= 10) {
    for (const m of [1, 2, 5]) {
      const step = m * size
      if (max <= most * step) return Array.from({ length: Math.max(Math.min(3, most), Math.ceil(max / step)) + 1 }, (_, i) => i * step)
    }
  }
}

/** What the two charts take where the page does not set it. */
export const [AGE_HEIGHT, WEEKS_HEIGHT] = [190, 176]

export const weekLabel = (w: WeekBar) => (w.now ? 'This week' : w.label)

/** The plate behind a chart's lettering that changed; `x` and `y` are the lettering's. */
function Mark({ x, y, text }: { x: number; y: number; text: string }) {
  const wide = text.length * CHAR + 8
  return <rect className="mt-hit" x={x - wide / 2} y={y - 11} width={wide} height={14} rx={3} />
}

interface Column { key: string; label: string; tone?: string; parts: { n: number; tone: string }[] }

/** Stacked columns over a whole-number scale: what the age and the weekly charts share. */
function Columns({ width, height, columns, top = 20, under }: {
  width: number; height: number; columns: Column[]
  /** Where the scale's highest line sits: room above it for the totals, and for what `under` letters. */
  top?: number
  /** Drawn behind, given where a column starts (or, past the last, ends) and the plot's bottom. */
  under?(start: (i: number) => number, bottom: number): ReactNode
}) {
  const marks = useMarks()
  const [left, right, bottom] = [40, width - 16, height - 20]
  // A line of the scale's lettering needs 16px.
  const steps = Math.min(4, Math.max(1, Math.floor((bottom - top) / 16)))
  const ticks = countTicks(Math.max(...columns.map((c) => sum(c.parts.map((p) => p.n)))), steps)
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
            {marks.has(c.key) && <Mark x={middle} y={y - 5} text={String(total)} />}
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
    <table>
      <caption>{caption}</caption>
      <thead><tr><th scope="col">{first}</th><th scope="col">Pull requests</th><th scope="col">Issues</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.pulls}</td><td>{r.issues}</td></tr>)}</tbody>
    </table>
  )
}

/** Your open work by the time since anything happened on it; from a week on it is stale, on a pale amber area. */
export function AgeChart({ buckets }: { buckets: AgeBucket[] }) {
  if (buckets.every((b) => b.pulls + b.issues === 0)) return <p className="mt-none">Nothing open on you</p>
  const firstStale = buckets.findIndex((b) => b.stale)
  const columns = buckets.map((b): Column => ({
    key: b.label, label: b.label, tone: b.stale ? 'stale' : undefined,
    parts: [{ n: b.pulls, tone: 'pr' }, { n: b.issues, tone: 'issue' }],
  }))
  return (
    <Chart
      height={AGE_HEIGHT}
      draw={(width, height) => (
        <Columns
          width={width} height={height} columns={columns} top={31}
          under={(start, bottom) => (
            <>
              <rect className="mt-stale" x={start(firstStale)} y={0} width={start(buckets.length) - start(firstStale)} height={bottom} />
              {/* Over the highest total a column can carry, so the two never meet. */}
              <text className="mt-mark stale" x={start(firstStale) + 6} y={12}>stale</text>
            </>
          )}
        />
      )}
      values={<CountTable caption="Open work by age" first="Since last activity" rows={buckets} />}
    />
  )
}

/** What you finished in each of the five weeks, pull requests under issues; this week is still running. */
export function WeeksChart({ weeks }: { weeks: WeekBar[] }) {
  if (weeks.every((w) => w.pulls + w.issues === 0)) return <p className="mt-none">Nothing finished in the last 5 weeks</p>
  const columns = weeks.map((w): Column => ({
    key: w.start, label: w.now ? 'so far' : w.label, tone: w.now ? 'now' : undefined,
    parts: [{ n: w.pulls, tone: 'pr' }, { n: w.issues, tone: 'issue' }],
  }))
  return (
    <Chart
      height={WEEKS_HEIGHT}
      draw={(width, height) => <Columns width={width} height={height} columns={columns} />}
      values={<CountTable caption="Finished per week" first="Week" rows={weeks.map((w) => ({ ...w, label: w.now ? 'This week so far' : w.label }))} />}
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
      values={(
        <table>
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
      values={<p>{active} active, {stale} stale</p>}
    />
  )
}
