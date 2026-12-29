import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { Board, Card as CardModel, Lane, RowKind } from '../../domain/types'
import { foldSummary, type CardSize } from '../../rules/cardSize'
import { NO_CHANGES, type CardChanges } from '../../rules/changed'
import { splitDone } from '../../rules/doneDays'
import { localDate } from '../../rules/time'
import { CLOSE_MS, Collapse } from '../Collapse'
import { inCommandBar, isTyping } from '../CommandBar'
import { useEscape } from '../escape'
import { chipDate } from '../Header'
import { Icon, type OcticonName } from '../Icon'
import { reducedMotion } from '../motion'
import { useFlip } from '../useFlip'
import { useScrollFade } from '../useScrollFade'
import { Card, LANE_TONE, UrgentText } from './Card'
import { ColumnArt } from './ColumnArt'
import { EarlierDone } from './EarlierDone'
import { ParentCard } from './ParentCard'

const LANES: Lane[] = ['next', 'progress', 'done']
const GROUPS: { kind: RowKind; label: string; icon: OcticonName }[] = [
  { kind: 'bugs', label: 'Bugs', icon: 'bug' },
  { kind: 'work', label: 'Features and tasks', icon: 'issue-opened' },
  { kind: 'reviews', label: 'Your reviews', icon: 'eye' },
]

/**
 * An empty column says why: nothing there (on a past day's Done, nothing finished that day), or what the filters
 * hide, counted, with Clear filters. Without a count (`hidden` absent) it falls back to "with these filters".
 */
function EmptyColumn({ lane, day, hidden, filtersActive, onClearFilters }: {
  lane: Lane; day: string | null; hidden: number | undefined; filtersActive: boolean; onClearFilters?: () => void
}) {
  const clear = onClearFilters && <>{' '}<button type="button" className="lnk" onClick={onClearFilters}>Clear filters</button></>
  const pastDone = day !== null && lane === 'done'
  if (hidden !== undefined && hidden > 0) {
    const what = pastDone ? `${hidden} finished on ${chipDate(day)}` : itemCount(hidden)
    return <p className="col-empty">{what}, none match these filters{clear}</p>
  }
  if (hidden === undefined && filtersActive) return <p className="col-empty">Nothing here with these filters{clear}</p>
  return <p className="col-empty">{pastDone ? `Nothing finished on ${chipDate(day)}` : 'Nothing here'}</p>
}

export function laneName(lane: Lane, board: Board, doneWindowDays: number): string {
  if (lane === 'next') return 'Next'
  if (lane === 'progress') return 'In progress'
  // The date, not just the weekday: browsing reaches 30 days back, where two Tuesdays would read alike.
  if (board.day) return `Done on ${chipDate(board.day.date)}`
  if (board.mode.kind === 'sprint') return 'Done this sprint'
  return doneWindowDays === 7 ? 'Done this week' : `Done in the last ${doneWindowDays} days`
}

/** What the line over Done's older work calls it, after its count. */
const earlierName = (board: Board, doneWindowDays: number) =>
  board.mode.kind === 'sprint' ? 'earlier this sprint' : doneWindowDays === 7 ? 'earlier this week' : 'earlier'

/**
 * J and K step through the `[data-card]` title buttons inside `root`, in the
 * order they appear: down each column, then on to the next. The up and down
 * arrows do the same once a card has focus; before that they scroll. Keys stay
 * quiet while typing, with a modifier held, or while a menu in the app header
 * (project filter, Columns) is open. Expand buttons elsewhere carry
 * aria-expanded too, so the check is scoped to the header.
 */
export function stepFocus(e: KeyboardEvent, root: HTMLElement | null): void {
  if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || inCommandBar(e.target)) return
  if (document.querySelector('header.hd [aria-expanded="true"]')) return
  const key = e.key.toLowerCase()
  const arrow = e.key === 'ArrowDown' || e.key === 'ArrowUp'
  if (key !== 'j' && key !== 'k' && !arrow) return
  // A folding group's cards stay in the DOM while they close, inert: they are passed over.
  const targets = [...(root?.querySelectorAll<HTMLElement>('[data-card]') ?? [])].filter((c) => !c.closest('[inert]'))
  const at = targets.findIndex((c) => c.contains(document.activeElement))
  if (targets.length === 0 || (arrow && at < 0)) return
  e.preventDefault()
  const forward = key === 'j' || e.key === 'ArrowDown'
  const next = at < 0 ? (forward ? 0 : targets.length - 1)
    : Math.min(Math.max(at + (forward ? 1 : -1), 0), targets.length - 1)
  const target = targets[next]
  // Within its own scroller (a column, or the table's rows), only as far as it takes to show the whole card.
  target.focus({ preventScroll: true })
  ;(target.closest('article, tr') ?? target).scrollIntoView?.({ block: 'nearest' })
}

/** What a click on a card may hit and still mean "the card": anything but its own controls and links. */
const CONTROL = 'a, button, input, select, textarea, [role=menuitem]'

const itemCount = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

/**
 * The board: three tinted columns (Next, In progress, Done), each listing its cards in groups (Bugs,
 * Features and tasks, Your reviews) under a small heading. Empty groups are left out. A group folds
 * from any of its headings, in every column at once, down to a tile on the card surface that sums up what
 * its cards still need.
 */
export function BoardView({
  board, onOpen, doneWindowDays = 7, foldedGroups = [], onFoldedGroupsChange, filtersActive = false, onClearFilters,
  cardSize = 'medium', layoutKey = '', refreshId, changes = NO_CHANGES, fading = false, loadDescription, artworks = true,
}: {
  board: Board; onOpen: (url: string) => void; doneWindowDays?: number
  /** How much each card shows. */
  cardSize?: CardSize
  /** Quick filters are on: an empty column says so, with a way to clear them. */
  filtersActive?: boolean
  onClearFilters?: () => void
  /** Groups folded to their heading; their cards fold away (inert while closing), so J and K pass over them. */
  foldedGroups?: RowKind[]
  onFoldedGroupsChange?: (groups: RowKind[]) => void
  /** What the board shows (project, filters, view, size): when it changes, cards slide to their new places. */
  layoutKey?: string
  /** The refresh the data came from: on a new one, cards that changed column fade out and in at their new place. */
  refreshId?: string | null
  /** What the last refresh changed, by card: marked until it has been seen, then `fading`. */
  changes?: CardChanges
  fading?: boolean
  /** A column with every group folded shows a picture in the room that leaves. */
  artworks?: boolean
  /** Fetches an item's description when its card opens. */
  loadDescription?(id: string): Promise<string | null>
}) {
  const root = useRef<HTMLDivElement>(null)
  useFlip(root, `${layoutKey}|${cardSize}`, { refreshId })
  // Each column's list scrolls on its own, its scroll bar hidden; the edge with more cards fades.
  const listFade = useScrollFade<HTMLDivElement>()

  // J and K (and the arrows, from a card) move focus through the cards in reading order; Enter opens one.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stepFocus(e, root.current)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // One card open at a time, in place: a click on it (anything but its own controls and its details) or Enter on its
  // title opens it, and folds it again; Esc folds it, focus back on its title. A card that leaves the board closes.
  const [openKey, setOpenKey] = useState<string | null>(null)
  const present = openKey !== null && Object.values(board.cells).some((lanes) => Object.values(lanes).some((cards) => cards.some((c) => c.key === openKey)))
  const open = present ? openKey : null
  const onCardClick = (e: ReactMouseEvent) => {
    const t = e.target as Element
    const article = t.closest<HTMLElement>('article[data-flip]')
    if (!article || t.closest('.cdx')) return
    const control = t.closest(CONTROL)
    if (control && article.contains(control) && !control.matches('[data-card]')) return
    if (window.getSelection()?.toString()) return
    const key = article.dataset.flip!
    setOpenKey(open === key ? null : key)
  }
  useEscape('card', open !== null, () => {
    setOpenKey(null)
    root.current?.querySelector<HTMLElement>(`article[data-flip="${CSS.escape(open!)}"] [data-card]`)?.focus({ preventScroll: true })
  })
  // Once it has unfolded, the open card comes into its column's view, as little as it takes.
  useEffect(() => {
    if (open === null) return
    const t = setTimeout(() => {
      root.current?.querySelector(`article[data-flip="${CSS.escape(open)}"]`)
        ?.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
    }, CLOSE_MS)
    return () => clearTimeout(t)
  }, [open])

  const name = (lane: Lane) => laneName(lane, board, doneWindowDays)
  const today = new Date(board.generatedAt)
  const toggle = (kind: RowKind) => {
    const folding = !foldedGroups.includes(kind)
    // A focused card is about to go; the heading of its own group, in its column, keeps the focus there.
    if (folding) {
      const focused = document.activeElement
      const holder = [...(root.current?.querySelectorAll<HTMLElement>(`[data-group="${kind}"]`) ?? [])]
        .find((g) => g.contains(focused) && !g.querySelector('.cgh')?.contains(focused))
      holder?.querySelector<HTMLButtonElement>('.cgh')?.focus()
    }
    onFoldedGroupsChange?.(folding ? [...foldedGroups, kind] : foldedGroups.filter((k) => k !== kind))
  }

  const draw = (card: CardModel, { anchor, still }: { anchor?: string; still?: boolean }) => {
    const Drawn = card.parent ? ParentCard : Card
    return (
      <Drawn
        key={card.key} card={card} onOpen={onOpen} size={cardSize} today={today} change={still ? undefined : changes.get(card.key)} anchor={anchor}
        still={still} expanded={still ? undefined : open === card.key} loadDescription={loadDescription}
      />
    )
  }
  // Done is today's work first, in its groups; what was finished before waits under it. A past day's Done is that day's.
  const { now: doneNow, earlier } = board.day ? { now: null, earlier: [] } : splitDone(board.cells, today)
  const cardsIn = (kind: RowKind, lane: Lane) => (lane === 'done' && doneNow ? doneNow[kind] : board.cells[kind][lane])

  return (
    <div className={`board size-${cardSize}${board.day ? ' past-day' : ''}${fading ? ' chg-fading' : ''}`} ref={root} onClick={onCardClick}>
      {LANES.map((lane) => {
        const groups = GROUPS.filter((g) => cardsIn(g.kind, lane).length > 0)
        const before = lane === 'done' ? earlier : []
        const count = GROUPS.reduce((n, g) => n + cardsIn(g.kind, lane).length, 0)
        return (
          <section
            key={lane} className={`col ${LANE_TONE[lane]}${board.day && lane === 'done' ? ' on-day' : ''}`} aria-label={name(lane)}
          >
            <div className="ch" data-anchor={`heading-${lane}`}>
              <span className="cn">{name(lane)}</span>
              <span className="cc">{before.length > 0 ? `${count} today` : itemCount(count)}</span>
              {/* A past day: only Done is that day's; Next and In progress are the board as it is now, and say so. */}
              {lane !== 'done' && board.day && <span className="now-tag">Now</span>}
            </div>
            <div className="col-list" ref={listFade} data-flip-clip="">
              {groups.length === 0 && before.length > 0 && <p className="col-empty">Nothing finished yet today</p>}
              {groups.length === 0 && before.length === 0 && (
                <EmptyColumn
                  lane={lane} day={board.day?.date ?? null} hidden={board.hidden?.[lane]}
                  filtersActive={filtersActive} onClearFilters={onClearFilters}
                />
              )}
              {groups.map((group, g) => {
                const cards = cardsIn(group.kind, lane)
                const folded = foldedGroups.includes(group.kind)
                // Folded, the tile says what its cards still need, from their own signals; nothing, one line.
                const summary = folded ? foldSummary(cards, today) : []
                return (
                  <section
                    key={group.kind} className={folded ? 'cg folded' : 'cg'} data-group={group.kind}
                    aria-label={`${group.label}, ${name(lane)}`}
                  >
                    <button
                      type="button" className={`cgh ${group.kind}`} data-flip-head={`${lane}-${group.kind}`} aria-expanded={!folded}
                      onClick={() => toggle(group.kind)}
                    >
                      <Icon name={group.icon} size={12} className="gi" />
                      <span className="gl"><span className="gn">{group.label}</span>{' '}<span className="gc">{cards.length}</span></span>
                      {summary.length > 0 && (
                        <span className="gsum">
                          {summary.map((part) => (
                            <span key={part.kind} className="gsum-i">
                              {/* The comma is for the heading's name; the flex box drops the space on screen. */}
                              <span className="vh">,</span>{' '}
                              <UrgentText signal={part} />
                            </span>
                          ))}
                        </span>
                      )}
                      <Icon name="chevron-down" size={12} className="gf chev" />
                    </button>
                    <Collapse open={!folded}>
                      <div className="cg-cards">
                        {/* The column's first card is one the layout guard watches. */}
                        {cards.map((card, i) => draw(card, { anchor: g === 0 && i === 0 ? `card-${lane}` : undefined }))}
                      </div>
                    </Collapse>
                  </section>
                )
              })}
              {before.length > 0 && (
                <EarlierDone days={before} today={localDate(today)} when={earlierName(board, doneWindowDays)} render={(card, still) => draw(card, { still })} />
              )}
              {groups.length + before.length > 0 && (board.hidden?.[lane] ?? 0) > 0 && (
                <p className="col-hidden">{board.hidden![lane]} more hidden by filters</p>
              )}
              {artworks && groups.every((g) => foldedGroups.includes(g.kind)) && <ColumnArt lane={lane} bare={groups.length + before.length === 0} />}
            </div>
          </section>
        )
      })}
    </div>
  )
}
