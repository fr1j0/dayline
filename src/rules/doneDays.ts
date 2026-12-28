import type { Board, Card, RowKind } from '../domain/types'
import { localDate } from './time'

/** One earlier day's finished work, latest first. */
export interface DoneDay { day: string; cards: Card[] }

/** Done as today reads it: what was finished today, in its groups, and the rest by day, the latest day first. */
export function splitDone(cells: Board['cells'], today: Date): { now: Record<RowKind, Card[]>; earlier: DoneDay[] } {
  const todayStr = localDate(today)
  const now: Record<RowKind, Card[]> = { bugs: [], work: [], reviews: [] }
  const days = new Map<string, Card[]>()
  for (const row of ['bugs', 'work', 'reviews'] as const) {
    for (const card of cells[row].done) {
      const day = card.doneAt ? localDate(new Date(card.doneAt)) : todayStr
      if (day >= todayStr) now[row].push(card)
      else days.set(day, [...(days.get(day) ?? []), card])
    }
  }
  const earlier = [...days].sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, cards]) => ({ day, cards: cards.sort((a, b) => Date.parse(b.doneAt!) - Date.parse(a.doneAt!)) }))
  return { now, earlier }
}
