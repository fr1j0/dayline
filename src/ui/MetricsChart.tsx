import type { CSSProperties } from 'react'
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

/**
 * One measure per day of the week the week bar shows: thin accent bars on a baseline, the weekend hatched as in the
 * week bar. Only the peak and today carry their number; any other bar shows its own in place when focused or hovered,
 * never in a floating tooltip. A hidden table says the same to a screen reader.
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
  return (
    <section className="mc">
      <div className="mc-h">
        <h3>{title}</h3>
        <span className="mc-note">
          {peaks.length > 0 && <span>Peak {joined(peaks.map((d) => SHORT[weekday(d.date)]))}, {max}</span>}
          {hiddenWeekend > 0 && <span>+{hiddenWeekend} on the weekend</span>}
        </span>
      </div>
      <div className="mc-plot">
        <div className="mc-grid" aria-hidden="true">
          {ticks.map((t) => <span key={t} className="mc-gl" style={{ bottom: `${top > 0 ? (t / top) * 100 : 0}%` }}><span>{t}</span></span>)}
        </div>
        <div className="mc-bars">
          {days.map((d) => {
            const n = d[value]
            const on = !d.future && (d.today || (n === max && max > 0))
            return (
              <div key={d.date} className={d.today ? 'mc-slot today' : 'mc-slot'}>
                {d.future
                  ? <div className="mc-bar future" role="img" aria-label={`${longName(d.date)}: still to come`} />
                  : (
                    <div
                      className={d.weekend ? 'mc-bar wknd' : 'mc-bar'} role="img" tabIndex={0}
                      aria-label={`${longName(d.date)}: ${n} ${noun(n)}`}
                      style={{ '--h': top > 0 ? `${(n / top) * 100}%` : '0%' } as CSSProperties}
                    >
                      <span className={on ? 'mc-v on' : 'mc-v'} aria-hidden="true">{n}</span>
                      <i className="mc-fill" aria-hidden="true" />
                    </div>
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
