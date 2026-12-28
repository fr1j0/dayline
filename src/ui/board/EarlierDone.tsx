import { useState, type ReactNode } from 'react'
import type { Card } from '../../domain/types'
import type { DoneDay } from '../../rules/doneDays'
import { addDays } from '../../rules/time'
import { Collapse } from '../Collapse'
import { chipDate } from '../Header'
import { Icon } from '../Icon'

/** How many of the latest earlier cards show, faded, before the rest is opened. */
const PEEK = 3

/**
 * What was finished before today, under today's cards: one line that counts it, with the latest few cards fading out
 * below, so it is plain there is more and that it is not today's. Opened, a fold for each day, the latest one open.
 */
export function EarlierDone({ days, today, when, render }: {
  days: DoneDay[]
  /** Today, YYYY-MM-DD. */
  today: string
  /** "earlier this week" */
  when: string
  /** Draws a card; `still`, one that is only there for the eye. */
  render(card: Card, still: boolean): ReactNode
}) {
  const [open, setOpen] = useState(false)
  // The days whose fold is not as it starts: the latest open, the others closed.
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set())
  const turn = (day: string) => setTurned((was) => {
    const next = new Set(was)
    if (!next.delete(day)) next.add(day)
    return next
  })
  const count = days.reduce((n, d) => n + d.cards.length, 0)
  return (
    <div className="dn">
      <button type="button" className="dn-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><b>{count}</b> {when}</span>
        <Icon name="chevron-down" size={12} className="chev" />
      </button>
      {!open && (
        <div className="dn-peek" aria-hidden="true" onClick={() => setOpen(true)}>
          <div inert>{days.flatMap((d) => d.cards).slice(0, PEEK).map((card) => render(card, true))}</div>
        </div>
      )}
      <Collapse open={open}>
        {days.map(({ day, cards }, i) => {
          const shown = (i === 0) !== turned.has(day)
          const name = day === addDays(today, -1) ? 'Yesterday' : chipDate(day)
          return (
            <section key={day} className="cg" aria-label={`Done ${name}`}>
              <button type="button" className="cgh" aria-expanded={shown} onClick={() => turn(day)}>
                <span className="gl"><span className="gn">{name}</span>{' '}<span className="gc">{cards.length}</span></span>
                <Icon name="chevron-down" size={12} className="gf chev" />
              </button>
              <Collapse open={shown}><div className="cg-cards">{cards.map((card) => render(card, false))}</div></Collapse>
            </section>
          )
        })}
      </Collapse>
    </div>
  )
}
