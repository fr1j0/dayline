import { useEffect, useRef } from 'react'
import type { Board, Lane, RowKind } from '../../domain/types'
import { Icon, type OcticonName } from '../Icon'
import { Card } from './Card'
import { ParentCard } from './ParentCard'

const LANES: Lane[] = ['next', 'progress', 'done']
const ROWS: { kind: RowKind; label: string; icon: OcticonName }[] = [
  { kind: 'bugs', label: 'Bugs', icon: 'bug' },
  { kind: 'work', label: 'Features and tasks', icon: 'issue-opened' },
  { kind: 'reviews', label: 'Your reviews', icon: 'eye' },
]

export function laneName(lane: Lane, board: Board, doneWindowDays: number): string {
  if (lane === 'next') return 'Next'
  if (lane === 'progress') return 'In progress'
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

export function BoardView({ board, onOpen, doneWindowDays = 7, collapsedRows = [], onCollapsedRowsChange }: {
  board: Board; onOpen: (url: string) => void; doneWindowDays?: number
  /** Rows folded to a slim line; their cards are not rendered, so J and K pass over them. */
  collapsedRows?: RowKind[]
  onCollapsedRowsChange?: (rows: RowKind[]) => void
}) {
  const grid = useRef<HTMLDivElement>(null)

  // J and K move focus through the cards in reading order; Enter on a card opens it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => stepFocus(e, grid.current)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const laneCount = (lane: Lane) => ROWS.reduce((n, r) => n + board.cells[r.kind][lane].length, 0)
  const toggle = (kind: RowKind) => onCollapsedRowsChange?.(
    collapsedRows.includes(kind) ? collapsedRows.filter((k) => k !== kind) : [...collapsedRows, kind])

  return (
    <div className="grid" ref={grid}>
      <div />
      {LANES.map((lane) => (
        <div key={lane} className="ch">
          <span className="cn">{laneName(lane, board, doneWindowDays)}</span>
          <span className="cc">{laneCount(lane)}</span>
        </div>
      ))}
      {ROWS.map((row) => {
        const lanes = board.cells[row.kind]
        const count = LANES.reduce((n, l) => n + lanes[l].length, 0)
        const folded = collapsedRows.includes(row.kind)
        const head = (
          <button
            key={`${row.kind}-head`} type="button" className={`rh ${row.kind}${folded ? ' folded' : ''}`}
            aria-expanded={!folded} onClick={() => toggle(row.kind)}
          >
            <Icon name={row.icon} /><span>{row.label}</span><span className="rc">{count}</span>
            <Icon name={folded ? 'chevron-right' : 'chevron-down'} size={12} className="rf" />
          </button>
        )
        if (folded) {
          return [
            head,
            <ul key={`${row.kind}-line`} className={`fold-line ${row.kind}`} aria-label={`${row.label}, folded`}>
              {LANES.map((lane) => <li key={lane}>{itemCount(lanes[lane].length)}</li>)}
            </ul>,
          ]
        }
        return [
          head,
          ...LANES.map((lane) => (
            <section key={`${row.kind}-${lane}`} className={`cell ${row.kind}`} aria-label={`${row.label}, ${laneName(lane, board, doneWindowDays)}`}>
              {lanes[lane].map((card) => card.parent
                ? <ParentCard key={card.key} card={card} onOpen={onOpen} />
                : <Card key={card.key} card={card} onOpen={onOpen} />)}
            </section>
          )),
        ]
      })}
    </div>
  )
}
