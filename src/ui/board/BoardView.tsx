import { useEffect, useRef } from 'react'
import type { Board, Lane, RowKind } from '../../domain/types'
import type { CardSize } from '../../rules/cardSize'
import { inCommandBar } from '../CommandBar'
import { Icon, type OcticonName } from '../Icon'
import { Card, LANE_TONE } from './Card'
import { ParentCard } from './ParentCard'

const LANES: Lane[] = ['next', 'progress', 'done']
const GROUPS: { kind: RowKind; label: string; icon: OcticonName }[] = [
  { kind: 'bugs', label: 'Bugs', icon: 'bug' },
  { kind: 'work', label: 'Features and tasks', icon: 'issue-opened' },
  { kind: 'reviews', label: 'Your reviews', icon: 'eye' },
]

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function laneName(lane: Lane, board: Board, doneWindowDays: number): string {
  if (lane === 'next') return 'Next'
  if (lane === 'progress') return 'In progress'
  if (board.day?.kind === 'past') {
    const [y, m, d] = board.day.date.split('-').map(Number)
    return `Done on ${WEEKDAYS[new Date(y, m - 1, d).getDay()]}`
  }
  if (board.mode.kind === 'sprint') return 'Done this sprint'
  return doneWindowDays === 7 ? 'Done this week' : `Done in the last ${doneWindowDays} days`
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/**
 * J and K step through the `[data-card]` title buttons inside `root`, in the
 * order they appear: down each column, then on to the next. The up and down
 * arrows do the same once a card has focus; before that they scroll. Keys stay
 * quiet while typing, with a modifier held, or while a menu in the app header
 * (project filter, Columns) is open. Expand buttons elsewhere carry
 * aria-expanded too, so the check is scoped to the header.
 */
export function stepFocus(e: KeyboardEvent, root: HTMLElement | null): void {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || inCommandBar(e.target)) return
  if (document.querySelector('header.hd [aria-expanded="true"]')) return
  const key = e.key.toLowerCase()
  const arrow = e.key === 'ArrowDown' || e.key === 'ArrowUp'
  if (key !== 'j' && key !== 'k' && !arrow) return
  const targets = [...(root?.querySelectorAll<HTMLElement>('[data-card]') ?? [])]
  const at = targets.findIndex((c) => c.contains(document.activeElement))
  if (targets.length === 0 || (arrow && at < 0)) return
  e.preventDefault()
  const forward = key === 'j' || e.key === 'ArrowDown'
  const next = at < 0 ? (forward ? 0 : targets.length - 1)
    : Math.min(Math.max(at + (forward ? 1 : -1), 0), targets.length - 1)
  targets[next].focus() // focus() also scrolls the target into view
}

const itemCount = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

/**
 * The board: three tinted columns (Next, In progress, Done), each listing its cards in groups (Bugs,
 * Features and tasks, Your reviews) under a small heading. Empty groups are left out. A group folds
 * from any of its headings, in every column at once, down to the heading line.
 */
export function BoardView({
  board, onOpen, doneWindowDays = 7, foldedGroups = [], onFoldedGroupsChange, filtersActive = false, onClearFilters,
  cardSize = 'medium',
}: {
  board: Board; onOpen: (url: string) => void; doneWindowDays?: number
  /** How much each card shows. */
  cardSize?: CardSize
  /** Quick filters are on: an empty column says so, with a way to clear them. */
  filtersActive?: boolean
  onClearFilters?: () => void
  /** Groups folded to their heading; their cards are not rendered, so J and K pass over them. */
  foldedGroups?: RowKind[]
  onFoldedGroupsChange?: (groups: RowKind[]) => void
}) {
  const root = useRef<HTMLDivElement>(null)

  // J and K (and the arrows, from a card) move focus through the cards in reading order; Enter opens one.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stepFocus(e, root.current)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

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

  return (
    <>
      <div className={`board size-${cardSize}${board.day?.kind === 'past' ? ' past-day' : ''}`} ref={root}>
        {LANES.map((lane) => {
          const groups = GROUPS.filter((g) => board.cells[g.kind][lane].length > 0)
          const count = GROUPS.reduce((n, g) => n + board.cells[g.kind][lane].length, 0)
          return (
            <section key={lane} className={`col ${LANE_TONE[lane]}`} aria-label={name(lane)}>
              <div className="ch">
                <span className="cn">{name(lane)}</span>
                <span className="cc">{itemCount(count)}</span>
              </div>
              {groups.length === 0 && (filtersActive
                ? (
                  <p className="col-empty">
                    Nothing here with these filters
                    {onClearFilters && <>{' '}<button type="button" className="lnk" onClick={onClearFilters}>Clear filters</button></>}
                  </p>
                )
                : <p className="col-empty">Nothing here</p>)}
              {groups.map((group) => {
                const cards = board.cells[group.kind][lane]
                const folded = foldedGroups.includes(group.kind)
                return (
                  <section
                    key={group.kind} className={folded ? 'cg folded' : 'cg'} data-group={group.kind}
                    aria-label={`${group.label}, ${name(lane)}`}
                  >
                    <button
                      type="button" className={`cgh ${group.kind}`} aria-expanded={!folded}
                      onClick={() => toggle(group.kind)}
                    >
                      <Icon name={group.icon} size={12} className="gi" />
                      <span className="gl"><span className="gn">{group.label}</span>{' '}<span className="gc">{cards.length}</span></span>
                      <Icon name={folded ? 'chevron-right' : 'chevron-down'} size={12} className="gf" />
                    </button>
                    {!folded && cards.map((card) => card.parent
                      ? <ParentCard key={card.key} card={card} onOpen={onOpen} size={cardSize} today={today} />
                      : <Card key={card.key} card={card} onOpen={onOpen} size={cardSize} today={today} />)}
                  </section>
                )
              })}
            </section>
          )
        })}
      </div>
      <ul className="legend" aria-label="Status legend">
        {LANES.map((lane) => <li key={lane}><span className={`lg-mark ${LANE_TONE[lane]}`} aria-hidden="true" />{name(lane)}</li>)}
        <li><span className="lg-mark bugs" aria-hidden="true" />Bugs</li>
        <li><span className="lg-mark work" aria-hidden="true" />Features and tasks</li>
      </ul>
    </>
  )
}
