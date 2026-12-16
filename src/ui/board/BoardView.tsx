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

function laneName(lane: Lane, board: Board, doneWindowDays: number): string {
  if (lane === 'next') return 'Next'
  if (lane === 'progress') return 'In progress'
  if (board.mode.kind === 'sprint') return 'Done this sprint'
  return doneWindowDays === 7 ? 'Done this week' : `Done in the last ${doneWindowDays} days`
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

export function BoardView({ board, onOpen, doneWindowDays = 7 }: {
  board: Board; onOpen: (url: string) => void; doneWindowDays?: number
}) {
  const grid = useRef<HTMLDivElement>(null)

  // J and K move focus through the cards in reading order; Enter on a card opens it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return
      // An open popup (the project menu) owns the keyboard.
      if (document.querySelector('[aria-expanded="true"]')) return
      const key = e.key.toLowerCase()
      if (key !== 'j' && key !== 'k') return
      const cards = [...(grid.current?.querySelectorAll<HTMLElement>('[data-card]') ?? [])]
      if (cards.length === 0) return
      e.preventDefault()
      const at = cards.findIndex((c) => c.contains(document.activeElement))
      const next = at < 0 ? (key === 'j' ? 0 : cards.length - 1)
        : Math.min(Math.max(at + (key === 'j' ? 1 : -1), 0), cards.length - 1)
      cards[next].focus() // focus() also scrolls the card into view
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const laneCount = (lane: Lane) => ROWS.reduce((n, r) => n + board.cells[r.kind][lane].length, 0)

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
        return [
          <div key={`${row.kind}-head`} className={`rh ${row.kind}`}>
            <Icon name={row.icon} /><span>{row.label}</span><span className="rc">{count}</span>
          </div>,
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
