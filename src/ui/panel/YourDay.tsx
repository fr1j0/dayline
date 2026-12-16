import { useEffect, useRef, type ReactNode } from 'react'
import type { Board, Card, Lane, RowKind } from '../../domain/types'
import type { Brief } from '../../rules/brief'
import { browseBounds, browseWeek, canBrowse, dayKind } from '../../rules/browse'
import { DayBanner, dateOf, dayName, updatedText, type BrowseProps } from '../Header'
import { stepFocus } from '../board/BoardView'
import { Card as CardView, LANE_TONE, markClass } from '../board/Card'
import { Greeting } from '../Greeting'
import { Icon } from '../Icon'
import { reducedMotion } from '../motion'
import { useNow } from '../useNow'
import { useDaySlide } from '../useDaySlide'
import { useScrollFade } from '../useScrollFade'
import { useSyncTurn } from '../useSyncTurn'
import { BriefView } from './Brief'

const PER_LANE = 3
const ROWS: RowKind[] = ['bugs', 'work', 'reviews']
// One vocabulary with the board: Next, In progress, Done.
const LANES: { lane: Lane; name: string }[] = [
  { lane: 'next', name: 'Next' },
  { lane: 'progress', name: 'In progress' },
  { lane: 'done', name: 'Done' },
]
// Two letters, so Tuesday and Thursday never look alike.
const CHIP = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

/** Lower is more urgent: checks failing, overdue, bug, due soon, review, then the rest. */
function urgency(card: Card): number {
  if (card.signal?.kind === 'checks_failing') return 0
  if (card.signal?.kind === 'overdue') return 1
  if (card.isBug) return 2
  if (card.signal?.kind === 'due_soon') return 3
  if (card.row === 'reviews') return 4
  return 5
}

/** The most urgent cards of a lane across all rows, and how many are left out. Ties keep row and board order. */
export function pickLane(board: Board, lane: Lane, limit = PER_LANE): { cards: Card[]; more: number; total: number } {
  const all = ROWS.flatMap((row) => board.cells[row][lane])
  const ranked = all.map((card, i) => ({ card, i })).sort((a, b) => urgency(a.card) - urgency(b.card) || a.i - b.i)
  return { cards: ranked.slice(0, limit).map((r) => r.card), more: Math.max(all.length - limit, 0), total: all.length }
}

type FooterActions = { onOpenSettings: () => void; onQuit: () => void }

function Footer({ lastUpdated, now, onOpenSettings, onQuit }: {
  lastUpdated: string | null; now: Date
} & FooterActions) {
  const icon = useRef<HTMLSpanElement>(null)
  useSyncTurn(icon, lastUpdated)
  return (
    <footer className="yd-ft">
      <span className="yd-upd">
        <span className="sync-i" ref={icon}><Icon name="sync" size={12} /></span>
        {lastUpdated ? updatedText(lastUpdated, now) : 'Not updated yet'}
      </span>
      <button type="button" className="yd-icon" aria-label="Settings" title="Settings" onClick={onOpenSettings}>
        <Icon name="gear" size={12} />
      </button>
      <button type="button" className="yd-quit" onClick={onQuit}>Quit Dayline{' '}<kbd>⌘Q</kbd></button>
    </footer>
  )
}

export interface YourDayProps extends FooterActions {
  board: Board
  lastUpdated: string | null
  onOpen: (url: string) => void
  now?: Date
  /** The dropdown's own controls (pin, expand), at the end of the header. */
  controls?: ReactNode
  /** "<hello> <name>"; without it a hello of its own and no name. */
  greeting?: ReactNode
  /** The day shown and how to choose another; without it the chips show today's week and do nothing. */
  browse?: BrowseProps
  /** The written brief, above the lanes; none without it. */
  brief?: Brief | null
  /** A reference in the brief was opened. */
  onBriefOpened?: () => void
}

/** The collapsed dropdown: the board in miniature, three cards per lane at most. */
export function YourDay({
  board, lastUpdated, onOpen, now: fixedNow, controls, greeting, browse: given, brief, onBriefOpened, ...actions
}: YourDayProps) {
  const now = useNow(fixedNow)
  const fade = useScrollFade<HTMLDivElement>()
  const browse = given ?? { day: null, bounds: browseBounds(board.mode, now), loading: false, onSelect: () => {} }
  const { today } = browse.bounds
  const lanesBox = useRef<HTMLDivElement>(null)
  useDaySlide(lanesBox, browse.day, today)
  // J and K (and the arrows, from a card) move through the lanes' cards; the brief's references are passed over.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stepFocus(e, lanesBox.current)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  // "Everything else" brings the lanes to the top of the list.
  const toLanes = () => {
    const lanesEl = lanesBox.current
    const list = lanesEl?.closest<HTMLElement>('.yd-scroll')
    if (!lanesEl || !list) return
    const top = list.scrollTop + lanesEl.getBoundingClientRect().top - list.getBoundingClientRect().top
    list.scrollTo?.({ top, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }
  const lanes = LANES.map((l) => ({ ...l, ...pickLane(board, l.lane) }))

  const legend = new Map<string, Card['project']>()
  for (const card of lanes.flatMap((l) => l.cards)) legend.set(card.project?.id ?? '', card.project)

  return (
    <div className="yd">
      <header className="yd-h">
        <h1>{greeting ?? <Greeting name={null} />}</h1>
        <div className="yd-hr">
          <ul className="yd-days" aria-label="This week">
            {browseWeek(browse.day, browse.bounds).map((day) => {
              const kind = dayKind(day, today)
              return (
                <li key={day}>
                  <button
                    type="button" className={kind === 'today' ? 'now' : kind}
                    aria-current={kind === 'today' ? 'date' : undefined} aria-pressed={(browse.day ?? today) === day}
                    aria-label={`Show ${dayName(day)}`} title={dayName(day)} disabled={!canBrowse(day, browse.bounds)}
                    onClick={() => browse.onSelect(day === today ? null : day)}
                  >
                    {CHIP[dateOf(day).getDay()]}
                  </button>
                </li>
              )
            })}
          </ul>
          {controls && <div className="yd-ctl">{controls}</div>}
        </div>
      </header>
      <DayBanner
        day={browse.day} today={today} loading={browse.loading} failed={browse.failed} onRetry={browse.onRetry}
        onBack={() => browse.onSelect(null)} className="yd-bar"
      />
      {/* Header and footer stay put; when the screen is too short for it all, only this part scrolls. */}
      <div className="yd-scroll" ref={fade} data-fit-scroll="">
        {/* The brief describes today: another day browsed hides it. */}
        {brief && !browse.day && !board.day && (
          <BriefView brief={brief} onOpen={onOpen} onRest={toLanes} onOpened={onBriefOpened} />
        )}
        <div className={board.day?.kind === 'past' ? 'yd-lanes past-day' : 'yd-lanes'} ref={lanesBox}>
          {lanes.map(({ lane, name, cards, more, total }) => (
            <section key={lane} className={`yd-lane ${LANE_TONE[lane]}`} aria-labelledby={`yd-${lane}`}>
              <div className="ch">
                <h2 id={`yd-${lane}`} className="cn">{name}</h2>
                <span className="cc">{total}</span>
              </div>
              {cards.map((card) => <CardView key={card.key} card={card} onOpen={onOpen} size="compact" />)}
              {cards.length === 0 && <span className="yd-more">Nothing here</span>}
              {more > 0 && <span className="yd-more">+{more} more</span>}
            </section>
          ))}
        </div>
        {legend.size > 0 && (
          <ul className="yd-legend" aria-label="Projects">
            {[...legend.values()].map((p) => (
              <li key={p?.id ?? ''}><span className={markClass(p)} />{p?.title ?? 'No project'}</li>
            ))}
          </ul>
        )}
      </div>
      <Footer lastUpdated={lastUpdated} now={now} {...actions} />
    </div>
  )
}

/** The collapsed dropdown before the board is ready: failed, or (`children` a skeleton) loading. */
export function YourDayMessage({ children, lastUpdated, controls, greeting, action, plain = false, ...actions }: {
  children: ReactNode; lastUpdated: string | null; controls?: ReactNode; greeting?: ReactNode
  /** `children` is laid out as it is, not as a line of text (the loading skeleton). */
  plain?: boolean
  /** What the user can do about it, under the message. */
  action?: ReactNode
} & FooterActions) {
  const now = useNow()
  return (
    <div className="yd">
      <header className="yd-h">
        <h1>{greeting ?? <Greeting name={null} />}</h1>
        {controls && <div className="yd-ctl">{controls}</div>}
      </header>
      {plain ? children : <p className="yd-msg">{children}</p>}
      {action && <div className="yd-act">{action}</div>}
      <Footer lastUpdated={lastUpdated} now={now} {...actions} />
    </div>
  )
}
