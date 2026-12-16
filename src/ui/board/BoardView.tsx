import { useEffect, useRef } from 'react'
import type { Board, Lane, RowKind } from '../../domain/types'
import { Icon, type OcticonName } from '../Icon'
import { Card, LANE_TONE } from './Card'
import { ParentCard } from './ParentCard'

const LANES: Lane[] = ['next', 'progress', 'done']
const ROWS: { kind: RowKind; label: string; icon: OcticonName }[] = [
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
 * J and K step through the `[data-card]` title buttons inside `root`. They stay
 * quiet while typing, with a modifier held, or while a menu in the app header
 * (project filter, Columns) is open. Expand buttons elsewhere carry
 * aria-expanded too, so the check is scoped to the header.
 */
export function stepFocus(e: KeyboardEvent, root: HTMLElement | null): void {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
  if (document.querySelector('header.hd [aria-expanded="true"]')) return
  const key = e.key.toLowerCase()
  if (key !== 'j' && key !== 'k') return
  const targets = [...(root?.querySelectorAll<HTMLElement>('[data-card]') ?? [])]
  if (targets.length === 0) return
  e.preventDefault()
  const at = targets.findIndex((c) => c.contains(document.activeElement))
  const next = at < 0 ? (key === 'j' ? 0 : targets.length - 1)
    : Math.min(Math.max(at + (key === 'j' ? 1 : -1), 0), targets.length - 1)
  targets[next].focus() // focus() also scrolls the target into view
}

const itemCount = (n: number) => (n === 0 ? 'None' : `${n} ${n === 1 ? 'item' : 'items'}`)

/**
 * Every grid item is placed by hand: the column tints span all four grid rows,
 * and auto-placement would route the rows around them. Grid row 1 holds the
 * column headers; the swimlane rows follow.
 */
const at = (row: number, column: number | string) => ({ gridRow: row, gridColumn: column })

export function BoardView({ board, onOpen, doneWindowDays = 7, collapsedRows = [], onCollapsedRowsChange }: {
  board: Board; onOpen: (url: string) => void; doneWindowDays?: number
  /** Rows folded to a slim line; their cards are not rendered, so J and K pass over them. */
  collapsedRows?: RowKind[]
  onCollapsedRowsChange?: (rows: RowKind[]) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  const heads = useRef(new Map<RowKind, HTMLButtonElement>())

  // J and K move focus through the cards in reading order; Enter on a card opens it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stepFocus(e, grid.current)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const name = (lane: Lane) => laneName(lane, board, doneWindowDays)
  const laneCount = (lane: Lane) => ROWS.reduce((n, r) => n + board.cells[r.kind][lane].length, 0)
  const toggle = (kind: RowKind) => {
    const folding = !collapsedRows.includes(kind)
    // A focused card is about to go; its row's button keeps the focus in place.
    const cells = grid.current?.querySelectorAll(`[data-row="${kind}"]`) ?? []
    if (folding && [...cells].some((c) => c.contains(document.activeElement))) heads.current.get(kind)?.focus()
    onCollapsedRowsChange?.(folding ? [...collapsedRows, kind] : collapsedRows.filter((k) => k !== kind))
  }

  return (
    <>
      <div className={board.day?.kind === 'past' ? 'grid past-day' : 'grid'} ref={grid}>
        {LANES.map((lane, i) => (
          <div key={`${lane}-tint`} className={`lane-col ${LANE_TONE[lane]}`} style={{ gridRow: '1 / -1', gridColumn: i + 2 }} />
        ))}
        {LANES.map((lane, i) => (
          <div key={lane} className={`ch ${LANE_TONE[lane]}`} style={at(1, i + 2)}>
            <span className="cn">{name(lane)}</span>
            <span className="cc">{itemCount(laneCount(lane))}</span>
          </div>
        ))}
        {ROWS.map((row, r) => {
          const lanes = board.cells[row.kind]
          const count = LANES.reduce((n, l) => n + lanes[l].length, 0)
          const folded = collapsedRows.includes(row.kind)
          const head = (
            <button
              key={`${row.kind}-head`} type="button" className={`rh ${row.kind}${folded ? ' folded' : ''}`}
              style={at(r + 2, 1)} aria-expanded={!folded} onClick={() => toggle(row.kind)}
              ref={(el) => { if (el) heads.current.set(row.kind, el); else heads.current.delete(row.kind) }}
            >
              <Icon name={row.icon} /><span>{row.label}</span><span className="rc">{count}</span>
              <Icon name={folded ? 'chevron-right' : 'chevron-down'} size={12} className="rf" />
            </button>
          )
          if (folded) {
            return [
              head,
              <ul key={`${row.kind}-line`} className={`fold-line ${row.kind}`} style={at(r + 2, '2 / -1')} aria-label={`${row.label}, folded`}>
                {LANES.map((lane) => (
                  <li key={lane}><span className="vh">{name(lane)}: </span>{itemCount(lanes[lane].length)}</li>
                ))}
              </ul>,
            ]
          }
          return [
            head,
            ...LANES.map((lane, i) => (
              <section
                key={`${row.kind}-${lane}`} className={`cell ${row.kind}`} style={at(r + 2, i + 2)} data-row={row.kind}
                aria-label={`${row.label}, ${name(lane)}`}
              >
                {lanes[lane].map((card) => card.parent
                  ? <ParentCard key={card.key} card={card} onOpen={onOpen} laneLabel={name(lane)} />
                  : <Card key={card.key} card={card} onOpen={onOpen} laneLabel={name(lane)} />)}
              </section>
            )),
          ]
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
