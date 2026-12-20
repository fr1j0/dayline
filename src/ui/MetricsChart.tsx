import type { CSSProperties } from 'react'
import type { MetricsDay } from '../rules/metrics'
import { dayNumber, weekdayOf } from '../rules/time'

const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekday = (date: string) => weekdayOf(dayNumber(date))
const longName = (date: string) => `${LONG[weekday(date)]} ${Number(date.slice(8))}`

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
        {days.map((d) => {
          const n = d[value]
          const on = !d.future && (d.today || (n === max && max > 0))
          return (
            <div key={d.date} className="mc-slot">
              {d.future
                ? <div className="mc-bar future" role="img" aria-label={`${longName(d.date)}: still to come`} />
                : (
                  <div
                    className={d.weekend ? 'mc-bar wknd' : 'mc-bar'} role="img" tabIndex={0}
                    aria-label={`${longName(d.date)}: ${n} ${noun(n)}`}
                    style={{ '--h': max > 0 ? `${(n / max) * 100}%` : '0%' } as CSSProperties}
                  >
                    <span className={on ? 'mc-v on' : 'mc-v'} aria-hidden="true">{n}</span>
                    <i className="mc-fill" aria-hidden="true" />
                  </div>
                )}
              <span className="mc-d" aria-hidden="true">{SHORT[weekday(d.date)]}</span>
            </div>
          )
        })}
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
