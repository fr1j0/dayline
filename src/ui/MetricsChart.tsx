import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { MetricsDay } from '../rules/metrics'
import { dayNumber, weekdayOf } from '../rules/time'

const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekday = (date: string) => weekdayOf(dayNumber(date))
const longName = (date: string) => `${LONG[weekday(date)]} ${Number(date.slice(8))}`

/** The scale's top: the first even round number at or above the peak (4, 10, 50, 300), so its half is whole too. */
export function niceTop(max: number): number {
  if (max <= 0) return 0
  for (let size = 1; ; size *= 10) {
    for (const m of [1, 2, 3, 4, 5, 6, 8]) if (m * size >= max && (m * size) % 2 === 0) return m * size
  }
}

/** "Tue and Wed", "Mon, Tue and Wed". */
const joined = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * One measure per day of the week the week bar shows: accent bars on a quiet scale, the weekend hatched as in the week
 * bar, every day's number above its bar. Each past day is a button: choosing one, by click or with the arrow keys,
 * reads it out in the line above the chart (today until then), so nothing floats in a tooltip. Finished bars stack
 * pull requests merged under issues closed. A hidden table says the same to a screen reader.
 */
export function MetricsChart({ title, days, value, noun, hiddenWeekend }: {
  title: string; days: MetricsDay[]; value: 'finished' | 'reviews'
  /** The word after a number in a bar's name: "finished", "review" or "reviews". */
  noun(n: number): string
  /** Counted on a weekend the week bar hides. */
  hiddenWeekend: number
}) {
  const shown = days.filter((d) => !d.future)
  const max = Math.max(0, ...shown.map((d) => d[value]))
  const peaks = max > 0 ? shown.filter((d) => d[value] === max) : []
  const top = niceTop(max)
  const ticks = top > 0 ? [0, top / 2, top] : [0]
  const pct = (n: number) => (top > 0 ? `${(n / top) * 100}%` : '0%')

  const [chosen, setChosen] = useState<string | null>(null)
  const picked = shown.find((d) => d.date === chosen) ?? shown.find((d) => d.today) ?? shown[shown.length - 1]
  const bars = useRef(new Map<string, HTMLButtonElement>())
  const step = (e: KeyboardEvent, from: string) => {
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (dir === 0) return
    e.preventDefault()
    e.stopPropagation()
    const next = shown[shown.findIndex((d) => d.date === from) + dir]
    if (!next) return
    setChosen(next.date)
    bars.current.get(next.date)?.focus()
  }

  return (
    <section className="mc">
      <div className="mc-h">
        <h3>{title}</h3>
        <span className="mc-note">
          {peaks.length > 0 && <span className="mc-peak">Peak {joined(peaks.map((d) => SHORT[weekday(d.date)]))}, {max}</span>}
          {hiddenWeekend > 0 && <span>+{hiddenWeekend} on the weekend</span>}
        </span>
      </div>
      {picked && (
        <p className="mc-readout" aria-live="polite">
          <b>{SHORT[weekday(picked.date)]} {Number(picked.date.slice(8))}</b>
          <span className="mc-sep" aria-hidden="true"> · </span>
          <span>{picked[value]} {noun(picked[value])}</span>
          {value === 'finished' && (
            <>
              <span className="mc-sep" aria-hidden="true"> · </span>
              <span><i className="mc-key p" aria-hidden="true" />{plural(picked.finishedPulls, 'pull request')} merged</span>
              <span className="mc-sep" aria-hidden="true"> · </span>
              <span><i className="mc-key i" aria-hidden="true" />{plural(picked.finishedIssues, 'issue')} closed</span>
            </>
          )}
        </p>
      )}
      <div className="mc-plot">
        <div className="mc-grid" aria-hidden="true">
          {ticks.map((t) => <span key={t} className="mc-gl" style={{ bottom: pct(t) }}><span>{t}</span></span>)}
        </div>
        <div className="mc-bars">
          {days.map((d) => {
            const n = d[value]
            const on = !d.future && (d.today || (n === max && max > 0))
            const slot = ['mc-slot', d.today && 'today', d === picked && 'picked'].filter(Boolean).join(' ')
            return (
              <div key={d.date} className={slot}>
                {d.future
                  ? <div className="mc-bar future" role="img" aria-label={`${longName(d.date)}: still to come`} />
                  : (
                    <button
                      type="button" ref={(el) => { if (el) bars.current.set(d.date, el); else bars.current.delete(d.date) }}
                      className={d.weekend ? 'mc-bar wknd' : 'mc-bar'} aria-pressed={d === picked}
                      aria-label={`${longName(d.date)}: ${n} ${noun(n)}`}
                      onClick={() => setChosen(d.date)} onKeyDown={(e) => step(e, d.date)}
                      style={{ '--top': pct(n) } as CSSProperties}
                    >
                      <span className={on ? 'mc-v on' : 'mc-v'} aria-hidden="true">{n}</span>
                      {value === 'finished'
                        ? (
                          <span className="mc-stack" aria-hidden="true">
                            <i className="mc-seg p" style={{ '--h': pct(d.finishedPulls) } as CSSProperties} />
                            <i className="mc-seg i" style={{ '--h': pct(d.finishedIssues) } as CSSProperties} />
                          </span>
                        )
                        : (
                          <span className="mc-stack" aria-hidden="true">
                            <i className="mc-seg p" style={{ '--h': pct(n) } as CSSProperties} />
                          </span>
                        )}
                    </button>
                  )}
                <span className="mc-d" aria-hidden="true">{SHORT[weekday(d.date)]} {Number(d.date.slice(8))}</span>
              </div>
            )
          })}
        </div>
      </div>
      <table className="vh">
        <caption>{title}</caption>
        <tbody>
          {shown.map((d) => <tr key={d.date}><th scope="row">{longName(d.date)}</th><td>{d[value]}</td></tr>)}
        </tbody>
      </table>
    </section>
  )
}
