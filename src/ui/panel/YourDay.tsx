import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Board, ProjectMeta, WorkItem } from '../../domain/types'
import {
  needsYou, pickColumns, pillText, type Column, type Columns, type MiniCard, type MiniLane, type MiniType, type TodaySignal,
} from '../../rules/today'
import type { ReadyNotice } from '../../state/viewState'
import { RefreshLine, type RefreshLineState } from '../Footer'
import { Brand, noticeText } from '../Header'
import { CardActions } from '../board/CardActions'
import { CardPeek, type PeekSource } from './CardPeek'
import { Icon, type OcticonName } from '../Icon'
import { useNow } from '../useNow'
import { useScrollFade } from '../useScrollFade'

/** A signal's tint and ink, on its pill, and its Octicon. */
const TONE: Record<TodaySignal['kind'], { tone: 'bad' | 'rv' | 'due'; icon: OcticonName }> = {
  failing: { tone: 'bad', icon: 'x-circle' },
  review: { tone: 'rv', icon: 'eye' },
  late: { tone: 'due', icon: 'clock' },
  due_today: { tone: 'due', icon: 'clock' },
}

/** What the card is: its Octicon, ink and name. Finished work is closed or merged, in the review ink as GitHub has it. */
const TYPE: Record<MiniType, { icon: OcticonName; tone: string; label: string }> = {
  review: { icon: 'eye', tone: 'rv', label: 'Review' },
  bug: { icon: 'bug', tone: 'bad', label: 'Bug' },
  pr: { icon: 'git-pull-request', tone: 'ok', label: 'Pull request' },
  issue: { icon: 'issue-opened', tone: '', label: 'Issue' },
  closed: { icon: 'issue-closed', tone: 'rv', label: 'Closed issue' },
  merged: { icon: 'git-merge', tone: 'rv', label: 'Merged pull request' },
}

/** The columns, in board order, with the lane marks the board uses. */
const LANES: { lane: MiniLane; name: string; icon: OcticonName }[] = [
  { lane: 'next', name: 'Next', icon: 'circle' },
  { lane: 'progress', name: 'In progress', icon: 'dot-fill' },
  { lane: 'done', name: 'Done', icon: 'check-circle' },
]

/**
 * One card: type, "#n" and the signal's pill on top, the title below on two lines at most. A failing card is tinted;
 * Done's titles are quieter. Click or Enter shows it on the board, in the app; on hover, two quiet icons open it on
 * GitHub, the one way out, or copy its link.
 */
function CardView({ card, first, lane, faded, onOpen, onShow }: {
  card: MiniCard; first: boolean; lane: MiniLane; faded: boolean; onOpen(url: string): void; onShow(id: string): void
}) {
  const type = TYPE[card.type]
  const tone = card.signal ? TONE[card.signal.kind] : null
  const cls = ['yd-card', card.signal?.kind === 'failing' && 't-bad', lane === 'done' && 'dim', faded && 'faded']
    .filter(Boolean).join(' ')
  return (
    <li className="yd-li">
      <button
        type="button" className={cls} data-row={card.id} data-anchor={first ? `yd-card-${lane}` : undefined} title={card.title}
        onClick={() => onShow(card.id)}
      >
        <span className="yd-ct">
          <span className={`yd-ti ${type.tone}`} role="img" aria-label={type.label}><Icon name={type.icon} size={12} /></span>
          <span className="yd-n">#{card.number}</span>
          {card.signal && tone && (
            <span className={`yd-pill ${tone.tone}`}><Icon name={tone.icon} size={12} />{pillText(card.signal)}</span>
          )}
        </span>
        <span className="yd-t">{card.title}</span>
        {card.project && (
          <span className="yd-pj"><span className={`pm c${card.project.colorIndex % 6}`} aria-hidden="true" />{card.project.title}</span>
        )}
      </button>
      <CardActions url={card.url} onOpen={onOpen} className="yd-ca" />
    </li>
  )
}

/**
 * A column on its tinted well: the lane's mark, name and total, and every card, in a list that scrolls by itself.
 * Done is today's (else yesterday's) and says which; under it, the week's count when it holds more, which opens the
 * board.
 */
function ColumnView({ column, name, icon, only, onOpen, onOpenBoard, onShow }: {
  column: Column; name: string; icon: OcticonName; only: TodaySignal['kind'] | null; onOpen(url: string): void
  onOpenBoard(): void; onShow(id: string): void
}) {
  const { lane, cards, total, day, week = 0 } = column
  const title = day ? `${name} ${day}` : name
  return (
    <section className="yd-col" data-col={lane} aria-labelledby={`yd-h-${lane}`}>
      <h2 id={`yd-h-${lane}`} data-anchor={`yd-h-${lane}`}>
        <Icon name={icon} size={12} />{title}<span className="yd-count">{total}</span>
      </h2>
      {cards.length > 0
        ? (
          <ul className="yd-list">
            {cards.map((c, i) => (
              <CardView
                key={c.id} card={c} first={i === 0} lane={lane} onOpen={onOpen} onShow={onShow}
                faded={only !== null && lane !== 'done' && c.signal?.kind !== only}
              />
            ))}
          </ul>
        )
        : <p className="yd-none">{day ? 'Nothing yet today' : 'Nothing here'}</p>}
      {week > total && (
        <button type="button" className="yd-more" data-anchor={`yd-more-${lane}`} title="Open the board" onClick={onOpenBoard}>
          {week} this week
        </button>
      )}
    </section>
  )
}

/** A count's words: "2 failing", "1 review", "2 reviews", "3 late", "1 due today". */
function needText(kind: TodaySignal['kind'], count: number): string {
  switch (kind) {
    case 'failing': return `${count} failing`
    case 'review': return `${count} ${count === 1 ? 'review' : 'reviews'}`
    case 'late': return `${count} late`
    case 'due_today': return `${count} due today`
  }
}

/**
 * Under the header, what needs the user across Next and In progress, counted by kind, each in its pill's tint. A
 * count highlights those cards, fading the rest in place, so the columns still say how much is on; pressed again,
 * every card evenly. None at all: no line.
 */
function NeedsYou({ columns, only, onOnly }: {
  columns: Columns; only: TodaySignal['kind'] | null; onOnly(kind: TodaySignal['kind'] | null): void
}) {
  const counts = needsYou(columns)
  if (counts.length === 0) return null
  return (
    <div className="yd-needs" role="group" aria-label="Needs you">
      <span className="yd-needs-l" aria-hidden="true">Needs you</span>
      {counts.map(({ kind, count }) => (
        <button
          key={kind} type="button" className={`yd-need ${TONE[kind].tone}`} aria-pressed={only === kind}
          title={only === kind ? 'Show every card evenly' : 'Highlight these'} onClick={() => onOnly(only === kind ? null : kind)}
        >
          {needText(kind, count)}
        </button>
      ))}
    </div>
  )
}

const columnsIn = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('[data-col]')].map((c) => [...c.querySelectorAll<HTMLElement>('[data-row]')])

const STEP: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }

/** The column `el` sits in, by its place among the columns; -1 outside any. */
const columnOf = (list: HTMLElement, el: Element) => [...list.querySelectorAll('[data-col]')].findIndex((c) => c.contains(el))

/**
 * The arrow keys move between the cards: Up and Down within a column, Left and Right to the next column with cards,
 * at the same row or that column's last. "+N more" counts as the row under its column's last card: Up goes to that
 * card, Down stays, Left and Right go to the next column's last card. With no card focused, any arrow starts at the
 * first card.
 */
function useCardKeys(list: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const t = e.target
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
      const step = STEP[e.key]
      const el = list.current
      if (!step || !el) return
      const cols = columnsIn(el)
      const active = document.activeElement
      const more = active instanceof HTMLElement && active.classList.contains('yd-more') && el.contains(active) ? active : null
      const col = more ? columnOf(el, more) : cols.findIndex((c) => c.some((card) => card === active))
      let target: HTMLElement | undefined
      if (col < 0) {
        target = cols.find((c) => c.length > 0)?.[0]
      } else {
        const row = more ? cols[col].length : cols[col].findIndex((card) => card === active)
        const here = more ?? cols[col][row]
        const [dx, dy] = step
        if (dy !== 0) {
          target = more && dy > 0 ? more : cols[col][Math.min(Math.max(row + dy, 0), cols[col].length - 1)]
        } else {
          let to = col + dx
          while (cols[to] && cols[to].length === 0) to += dx
          target = cols[to] ? cols[to][Math.min(row, cols[to].length - 1)] : here
        }
      }
      if (!target) return
      e.preventDefault()
      target.focus({ preventScroll: true })
      target.scrollIntoView?.({ block: 'nearest' })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [list])
}

/** Where a card sits: its item, its column, and its place in that column. */
function placeOf(el: HTMLElement, card: HTMLElement): { id: string | null; col: number; index: number } {
  const cols = columnsIn(el)
  const col = cols.findIndex((c) => c.includes(card))
  return { id: card.dataset.row!, col, index: col < 0 ? 0 : cols[col].indexOf(card) }
}

/**
 * Keeps keyboard focus on its item across a refresh: a card that moves within or between columns is a new element,
 * so focus would fall to the page. It goes back to the same item, by its id; if the item is gone, to the card now
 * at the same place in its column, or that column's last. A focused "+N more" stays while its column still has
 * more; when a refresh takes it away, focus goes to that column's last card. Focus the user moved elsewhere is
 * left alone.
 */
function useKeepFocus(list: RefObject<HTMLElement | null>, shown: unknown) {
  const held = useRef<ReturnType<typeof placeOf> | null>(null)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const onIn = (e: FocusEvent) => {
      const t = e.target instanceof HTMLElement ? e.target : null
      const card = t?.closest<HTMLElement>('[data-row]')
      // "+N more" holds no item: its place is under its column's last card.
      held.current = card ? placeOf(el, card)
        : t?.classList.contains('yd-more') ? { id: null, col: columnOf(el, t), index: Infinity } : null
    }
    // A card removed by a refresh is disconnected by the time it loses focus: that focus is kept.
    const onOut = (e: FocusEvent) => {
      const to = e.relatedTarget
      if (e.target instanceof Node && e.target.isConnected && !(to instanceof Node && el.contains(to))) held.current = null
    }
    el.addEventListener('focusin', onIn)
    el.addEventListener('focusout', onOut)
    return () => {
      el.removeEventListener('focusin', onIn)
      el.removeEventListener('focusout', onOut)
    }
  }, [list])
  useLayoutEffect(() => {
    const el = list.current
    const was = held.current
    if (!el || !was || el.contains(document.activeElement)) return
    const cards = [...el.querySelectorAll<HTMLElement>('[data-row]')]
    const column = columnsIn(el)[was.col] ?? []
    const target = (was.id !== null ? cards.find((c) => c.dataset.row === was.id) : undefined)
      ?? column[Math.min(was.index, column.length - 1)]
    if (!target) {
      held.current = null
      return
    }
    target.focus({ preventScroll: true })
    held.current = placeOf(el, target)
  }, [list, shown])
}

/**
 * The brand on the left; on the right, the one control: expand to the board, as E does. Refresh and Settings live in
 * the expanded view, and the menu-bar icon's dot says something needs the user. The refresh line runs under it.
 */
function Header({ onOpenBoard, line }: { onOpenBoard(): void; line: RefreshLineState }) {
  return (
    <header className="yd-h">
      <Brand className="yd-brand" anchor="yd-brand" />
      <span className="yd-sp" />
      <button
        type="button" className="ib yd-expand" data-anchor="yd-expand" aria-label="Open the board (E)"
        title="Open the board (E)" onClick={onOpenBoard}
      >
        <Icon name="screen-full" />
      </button>
      <RefreshLine state={line} />
    </header>
  )
}

export interface YourDayProps {
  board: Board
  /** The fetched work, the weekly recap's: Done is what of it finished today, its week counted. */
  items: WorkItem[]
  /** The fetch's projects: finished work's project, by name and colour. */
  projects?: readonly ProjectMeta[]
  /** Opens a link on GitHub: only from a card's "Open on GitHub" icon, the one way out of the app. */
  onOpen(url: string): void
  onOpenBoard(): void
  /** Fetches an item's description for its preview. */
  loadDescription?(id: string): Promise<string | null>
  now?: Date
  /** The refresh line under the header: a streak while any fetch runs. */
  line?: RefreshLineState
  /** Offline, rate-limited and the like: one line under the header. */
  notice?: ReadyNotice | null
  /** A refused token or a missing scope: the notice line offers to sign in again, with a new token. */
  onSignIn?(): void
  /** Signing in again failed (the Keychain refused to sign out first): said under the notice. */
  signInError?: string | null
}

/**
 * The collapsed dropdown: a mini board. Next, In progress and Done side by side, each on its own well with its
 * total; every card of each, what needs the user first, in a list that scrolls by itself. Done is today's finished
 * work (else yesterday's), with the week's count under it. Data refreshes by itself (each show, every five minutes, ⌘R); the line under the header says so.
 */
export function YourDay({
  board, items, projects = NO_PROJECTS, onOpen, onOpenBoard, loadDescription, now: fixedNow, line = 'idle', notice = null, onSignIn,
  signInError = null,
}: YourDayProps) {
  const now = useNow(fixedNow)
  const columns = useMemo(() => pickColumns(board, items, now, projects), [board, items, now, projects])
  // One kind of need picked on the line: its cards in Next and In progress stand out, the rest fade in place. A kind
  // a refresh leaves with none shows every card evenly again.
  const [picked, setPicked] = useState<TodaySignal['kind'] | null>(null)
  const only = picked && needsYou(columns).some((n) => n.kind === picked) ? picked : null
  const fade = useScrollFade<HTMLDivElement>()
  const list = useRef<HTMLDivElement | null>(null)
  useCardKeys(list)
  useKeepFocus(list, columns)
  // A count picked: each column scrolls to its first highlighted card, which may sit below the fold. Only on the
  // pick itself, so a refresh never moves a column the user scrolled.
  useEffect(() => {
    const el = list.current
    if (!only || !el) return
    for (const lane of ['next', 'progress']) {
      el.querySelector<HTMLElement>(`[data-col=${lane}] .yd-card:not(.faded)`)?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [only])
  const setList = useCallback((el: HTMLDivElement | null) => { list.current = el; fade(el) }, [fade])
  // A card clicked: its preview floats by it, over the columns, so nothing moves. Clicked again, Esc, a click
  // elsewhere or a scroll closes it, and focus goes back to the card.
  const root = useRef<HTMLDivElement>(null)
  const [peek, setPeek] = useState<{ id: string; cardTop: number; cardBottom: number; left: number } | null>(null)
  const show = useCallback((id: string) => {
    if (peek?.id === id) { setPeek(null); return }
    const box = root.current?.getBoundingClientRect()
    const el = list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)
    if (!box || !el) return
    const r = el.getBoundingClientRect()
    const width = Math.min(300, box.width - 16)
    setPeek({
      id, cardTop: r.top - box.top, cardBottom: r.bottom - box.top,
      left: Math.max(8, Math.min(r.left - box.left + 12, box.width - width - 8)),
    })
  }, [peek])
  const close = useCallback(() => {
    const id = peek?.id
    setPeek(null)
    if (id) list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
  }, [peek])
  useEffect(() => {
    if (!peek) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null
      if (t?.closest('.ydp') || t?.closest(`[data-row="${CSS.escape(peek.id)}"]`)) return
      setPeek(null)
    }
    const onScroll = () => setPeek(null)
    const scrollers = [...(list.current?.querySelectorAll('.yd-list') ?? [])]
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown, true)
    scrollers.forEach((el) => el.addEventListener('scroll', onScroll))
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onDown, true)
      scrollers.forEach((el) => el.removeEventListener('scroll', onScroll))
    }
  }, [peek, close])
  const source = useMemo((): PeekSource | null => {
    if (!peek) return null
    for (const lanes of Object.values(board.cells)) {
      for (const cards of Object.values(lanes)) {
        const card = cards.find((c) => c.item.id === peek.id)
        if (card) return { item: card.item, card }
      }
    }
    const item = items.find((i) => i.id === peek.id)
    return item ? { item, card: null } : null
  }, [peek, board, items])
  const empty = LANES.every(({ lane }) => columns[lane].total === 0)
  return (
    <div className="yd" ref={root}>
      <Header onOpenBoard={onOpenBoard} line={line} />
      <NeedsYou columns={columns} only={only} onOnly={setPicked} />
      {/* The header stays put; when the screen is too short for it all, only this part scrolls. */}
      <div className="yd-scroll" ref={setList} data-fit-scroll="">
        {empty
          ? <p className="yd-empty">Nothing open. Enjoy the quiet.</p>
          : (
            <div className="yd-cols">
              {LANES.map(({ lane, name, icon }) => (
                <ColumnView
                  key={lane} column={columns[lane]} name={name} icon={icon} only={only} onOpen={onOpen} onOpenBoard={onOpenBoard}
                  onShow={show}
                />
              ))}
            </div>
          )}
      </div>
      {peek && source && (
        <CardPeek
          source={source} projects={projects} now={now} cardTop={peek.cardTop} cardBottom={peek.cardBottom} left={peek.left}
          onOpen={onOpen} onClose={close} loadDescription={loadDescription}
        />
      )}
      {/* At the bottom, so the columns never move when a notice comes or goes; the header and the line keep the top. */}
      {signInError && <p className="yd-msg yd-err" role="alert">{signInError}</p>}
      {notice && (
        <p className="yd-notice" role="status" title={noticeText(notice)}>
          <Icon name={notice.kind === 'offline' ? 'cloud-offline' : 'alert'} size={12} />
          <span className="msg">{noticeText(notice)}</span>
          {(notice.kind === 'auth' || notice.kind === 'scope') && onSignIn && (
            <button type="button" className="yd-notice-act" onClick={onSignIn}>Sign in</button>
          )}
        </p>
      )}
    </div>
  )
}

const NO_PROJECTS: readonly ProjectMeta[] = []

/** Loading stand-ins: three columns of cards, shaped like them. They say nothing themselves: the status speaks. */
export function SkeletonColumns() {
  return (
    <div className="yd-scroll" role="status" aria-label="Loading your work">
      <div className="yd-cols" aria-hidden="true">
        {[[78, 62, 70], [66, 74], [70, 58, 64]].map((widths, i) => (
          <div key={i} className="yd-col">
            <i className="sk-line sk-head" />
            <div className="yd-list">
              {widths.map((w, j) => (
                <div key={j} className="sk-mini"><i className="sk-line sk-short" /><i className="sk-line" style={{ width: `${w}%` }} /></div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The collapsed dropdown before the board is ready: failed, or (`children` the skeleton columns) loading. */
export function YourDayMessage({ children, action, plain = false, onOpenBoard, line = 'idle' }: {
  children: ReactNode
  /** `children` is laid out as it is, not as a line of text (the loading skeleton). */
  plain?: boolean
  /** What the user can do about it, under the message. */
  action?: ReactNode
  onOpenBoard(): void
  line?: RefreshLineState
}) {
  return (
    <div className="yd">
      <Header onOpenBoard={onOpenBoard} line={line} />
      {plain ? children : <p className="yd-msg">{children}</p>}
      {action && <div className="yd-act">{action}</div>}
    </div>
  )
}
