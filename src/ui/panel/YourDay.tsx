import { useEffect, useState, type ReactNode } from 'react'
import type { Board, Card, Lane, RowKind } from '../../domain/types'
import { browseBounds, browseWeek, canBrowse, dayKind } from '../../rules/browse'
import { DayBanner, dateOf, dayName, updatedText, type BrowseProps } from '../Header'
import { DimNote, LANE_TONE, cardClass } from '../board/Card'
import { Icon } from '../Icon'

const PER_LANE = 3
const ROWS: RowKind[] = ['bugs', 'work', 'reviews']
const LANES: { lane: Lane; name: string }[] = [
  { lane: 'next', name: 'Next' },
  { lane: 'progress', name: 'Doing' },
  { lane: 'done', name: 'Done' },
]
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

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
export function pickLane(board: Board, lane: Lane, limit = PER_LANE): { cards: Card[]; more: number } {
  const all = ROWS.flatMap((row) => board.cells[row][lane])
  const ranked = all.map((card, i) => ({ card, i })).sort((a, b) => urgency(a.card) - urgency(b.card) || a.i - b.i)
  return { cards: ranked.slice(0, limit).map((r) => r.card), more: Math.max(all.length - limit, 0) }
}

/** The one line under a card title, only when there is something to act on. */
function note(card: Card): { text: string; tone: 'bad' | 'bug' | 'due' | 'rv' } | null {
  if (card.lane === 'done') return null
  const { signal } = card
  if (signal?.kind === 'checks_failing' || signal?.kind === 'overdue') return { text: signal.text, tone: 'bad' }
  if (card.isBug) {
    const priority = card.item.projectValues.find((v) => v.projectId === card.project?.id)?.priority
    return { text: priority ? `Bug, ${priority.toLowerCase()}` : 'Bug', tone: 'bug' }
  }
  if (signal?.kind === 'due_soon') return { text: signal.text, tone: 'due' }
  if (card.row === 'reviews' && signal) return { text: signal.text, tone: 'rv' }
  return null
}

const markClass = (project: Card['project']) => `yd-pm ${project ? `c${project.colorIndex % 6}` : 'none'}`

function PanelCard({ card, onOpen }: { card: Card; onOpen: (url: string) => void }) {
  const n = note(card)
  return (
    <button
      type="button" className={cardClass(card.lane === 'done' ? 'yd-card dn' : 'yd-card', card)}
      title={`#${card.item.number} ${card.item.title}`} onClick={() => onOpen(card.item.url)}
    >
      <span className="yd-cb">
        <span className="yd-tt">
          <span className={markClass(card.project)} aria-hidden="true" />
          {card.isBug && <Icon name="bug" size={12} className="i-bad yd-bug" />}
          <span className="yd-nm">#{card.item.number}</span>{' '}{card.item.title}
        </span>
        {n && <span className={`yd-note ${n.tone}`}>{n.text}</span>}
        <DimNote dim={card.dim} />
      </span>
    </button>
  )
}

/** Re-renders every half minute, so "Updated 2 min ago" and today's chip stay true while the dropdown is open. */
function useNow(fixed?: Date): Date {
  const [now, setNow] = useState(() => fixed ?? new Date())
  useEffect(() => {
    if (fixed) return
    const tick = () => setNow(new Date())
    const timer = setInterval(tick, 30_000)
    window.addEventListener('focus', tick)
    return () => { clearInterval(timer); window.removeEventListener('focus', tick) }
  }, [fixed])
  return fixed ?? now
}

type FooterActions = { onOpenSettings: () => void; onQuit: () => void }

function Footer({ lastUpdated, now, onOpenSettings, onQuit }: {
  lastUpdated: string | null; now: Date
} & FooterActions) {
  return (
    <footer className="yd-ft">
      <span className="yd-upd">
        <Icon name="sync" size={12} />
        {lastUpdated ? updatedText(lastUpdated, now) : 'Not updated yet'}
      </span>
      <button type="button" className="yd-icon" aria-label="Settings" title="Settings" onClick={onOpenSettings}>
        <Icon name="gear" size={12} />
      </button>
      <button type="button" className="yd-icon" aria-label="Quit Dayline" title="Quit Dayline" onClick={onQuit}>
        <Icon name="sign-out" size={12} />
      </button>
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
  /** The day shown and how to choose another; without it the chips show today's week and do nothing. */
  browse?: BrowseProps
}

/** The collapsed dropdown: the board in miniature, three cards per lane at most. */
export function YourDay({ board, lastUpdated, onOpen, now: fixedNow, controls, browse: given, ...actions }: YourDayProps) {
  const now = useNow(fixedNow)
  const browse = given ?? { day: null, bounds: browseBounds(board.mode, now), loading: false, onSelect: () => {} }
  const { today } = browse.bounds
  const lanes = LANES.map((l) => ({ ...l, ...pickLane(board, l.lane) }))

  const legend = new Map<string, Card['project']>()
  for (const card of lanes.flatMap((l) => l.cards)) legend.set(card.project?.id ?? '', card.project)

  return (
    <div className="yd">
      <header className="yd-h">
        <h1>Your day</h1>
        <div className="yd-hr">
          <ul className="yd-days" aria-label="This week">
            {browseWeek(browse.day, browse.bounds).map((day) => {
              const kind = dayKind(day, today)
              return (
                <li key={day}>
                  <button
                    type="button" className={kind === 'today' ? 'now' : kind === 'past' ? 'past' : undefined}
                    aria-current={kind === 'today' ? 'date' : undefined} aria-pressed={(browse.day ?? today) === day}
                    aria-label={`Show ${dayName(day)}`} title={dayName(day)} disabled={!canBrowse(day, browse.bounds)}
                    onClick={() => browse.onSelect(day === today ? null : day)}
                  >
                    {LETTERS[dateOf(day).getDay()]}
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
      <div className={board.day?.kind === 'past' ? 'yd-lanes past-day' : 'yd-lanes'}>
        {lanes.map(({ lane, name, cards, more }) => (
          <section key={lane} className={`yd-lane ${LANE_TONE[lane]}`} aria-labelledby={`yd-${lane}`}>
            <h2 id={`yd-${lane}`}><span className={`spill ${LANE_TONE[lane]}`}>{name}</span></h2>
            {cards.map((card) => <PanelCard key={card.key} card={card} onOpen={onOpen} />)}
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
      <Footer lastUpdated={lastUpdated} now={now} {...actions} />
    </div>
  )
}

/** The collapsed dropdown before the board is ready: loading or failed. */
export function YourDayMessage({ children, lastUpdated, controls, action, ...actions }: {
  children: ReactNode; lastUpdated: string | null; controls?: ReactNode
  /** What the user can do about it, under the message. */
  action?: ReactNode
} & FooterActions) {
  const now = useNow()
  return (
    <div className="yd">
      <header className="yd-h">
        <h1>Your day</h1>
        {controls && <div className="yd-ctl">{controls}</div>}
      </header>
      <p className="yd-msg">{children}</p>
      {action && <div className="yd-act">{action}</div>}
      <Footer lastUpdated={lastUpdated} now={now} {...actions} />
    </div>
  )
}
