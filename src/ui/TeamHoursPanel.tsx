import { useState, type CSSProperties } from 'react'
import { hourName, type Hours, type TeamHours } from '../rules/hours'
import { Panel } from './FlowPanels'

const DAY = 24
const spoken = ({ from, to }: Hours) => `${hourName(from)} to ${hourName(to)}`
/** How far apart the numbered hours stand, so that no two ever touch: every one, for people within a few hours of each other. */
const stepOf = (hours: number) => (hours <= 18 ? 1 : hours <= 30 ? 2 : 3)

/**
 * When everyone usually works, in your time. Pointing at a teammate, or moving to them with Tab, lights the hours the two
 * of you share. Compared with you one by one: a team across the world may have no hour in common. `tone`: someone's colour.
 */
export function TeamHoursPanel({ rows, viewer, tone }: { rows: TeamHours[]; viewer: string; tone(login: string): string }) {
  const [at, setAt] = useState<string | null>(null)
  const isYou = (r: TeamHours) => r.person.login.toLowerCase() === viewer.toLowerCase()
  const you = rows.length > 0 && isYou(rows[0]) ? rows[0] : null
  const on = you && at !== null ? rows.find((r) => r !== you && r.person.login === at) ?? null : null
  const start = Math.min(...rows.map((r) => r.from))
  const span = Math.max(...rows.map((r) => r.to)) - start
  const place = ({ from, to }: Hours) => ({ '--from': (from - start) / span, '--long': (to - from) / span }) as CSSProperties
  const hours = rows.length === 0 ? [] : Array.from({ length: span + 1 }, (_, k) => start + k)
  return (
    <Panel
      title="When you overlap" wide
      aside={on ? `You and ${on.person.login}: ${on.shared ? spoken(on.shared) : 'no shared hours'}` : 'usual hours, in your time'} strong={on !== null}
    >
      {rows.length === 0
        ? <p className="mt-none">Not enough activity yet to tell usual hours</p>
        : (
          <>
            <ul className="ov">
              <li className="ov-lines" role="presentation" aria-hidden="true">
                {hours.map((h) => <i key={h} className={h % 6 === 0 ? 'six' : undefined} style={place({ from: h, to: h })} />)}
              </li>
              {rows.map((r, i) => {
                const { login } = r.person
                const lit = r === on || (r === you && on !== null) ? on!.shared : null
                const leave = () => setAt((now) => (now === login ? null : now))
                return (
                  <li
                    key={login} tabIndex={r === you || !you ? undefined : 0}
                    className={['ov-row', tone(login), r === you && 'you', on && r !== on && r !== you && 'dim'].filter(Boolean).join(' ')}
                    onMouseEnter={() => setAt(login)} onMouseLeave={leave} onFocus={() => setAt(login)} onBlur={leave}
                  >
                    <span className="vh">
                      {r === you
                        ? `You usually work ${spoken(r)}.`
                        : `${login} usually works ${spoken(r)}${you ? `, ${r.shared ? spoken(r.shared) : 'no shared hours'} with you` : ''}.`}
                    </span>
                    <span className="ov-name" title={login} aria-hidden="true">{r === you ? 'You' : login}</span>
                    <span className="ov-track" aria-hidden="true">
                      <i className="ov-bar" style={place(r)} />
                      {r === on && lit && <i className="ov-band" style={{ ...place(lit), '--rows': i + 1 } as CSSProperties} />}
                      {lit && <i className="ov-lit" style={place(lit)} />}
                    </span>
                  </li>
                )
              })}
            </ul>
            <div className="ov-hours" aria-hidden="true">
              {hours.filter((h) => ((h % DAY) + DAY) % stepOf(span) === 0).map((h) => <span key={h} className="ov-hour" style={place({ from: h, to: h })}>{hourName(h)}</span>)}
            </div>
          </>
        )}
    </Panel>
  )
}
