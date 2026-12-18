import type { Board, Card, ProjectMeta, RowKind, WorkItem } from '../domain/types'
import { dedupItems } from './board'
import { urgentSignal } from './cardSize'
import { overdueChild } from './parents'
import { doneThisWeek, recapMonday } from './recap'
import { cardTargetDate, failingOpenPull } from './signal'
import { dueSignal, localDate } from './time'

/** Why a card needs the user, in the dropdown's pill. */
export type TodaySignal = { kind: 'failing' } | { kind: 'review' } | { kind: 'late'; days: number } | { kind: 'due_today' }
/** What a card is, for its icon: open work by its type, finished work closed or merged. */
export type MiniType = 'review' | 'bug' | 'pr' | 'issue' | 'closed' | 'merged'
/** A card's project, by its name and colour mark; null for work on no project. */
export type MiniProject = { title: string; colorIndex: number } | null
/** One card of the dropdown's mini board, and its signal (null when nothing needs the user, and in Done). */
export interface MiniCard {
  id: string; number: number; title: string; url: string; type: MiniType; signal: TodaySignal | null; project: MiniProject
}
export type MiniLane = 'next' | 'progress' | 'done'
/** A column: every card it holds, which it scrolls through, and their count (its heading's). */
export interface Column {
  lane: MiniLane; cards: MiniCard[]; total: number
  /** Done only: whose finished work it holds, today's or (nothing yet today) yesterday's. */
  day?: 'today' | 'yesterday'
  /** Done only: the week's finished work, counted apart, as the recap counts it. */
  week?: number
}
/** The dropdown's three columns, and how many items need the user, shown or not: the header's count. */
export interface Columns { next: Column; progress: Column; done: Column }

const ROWS: RowKind[] = ['bugs', 'work', 'reviews']
const ORDER: TodaySignal['kind'][] = ['failing', 'review', 'late', 'due_today']

/** The pill's short words: "Failing", "Review", "2d late", "Due today". */
export function pillText(s: TodaySignal): string {
  switch (s.kind) {
    case 'failing': return 'Failing'
    case 'review': return 'Review'
    case 'late': return `${s.days}d late`
    case 'due_today': return 'Due today'
  }
}

/**
 * What needs the user now, in order: failing checks (an item's own, or a sub-issue's on a parent), a review asked of
 * them, overdue work (an overdue sub-issue of theirs on a parent), then work due today. A card with several takes
 * the first. Built on urgentSignal, so a pull of theirs waiting on others needs them only when its checks fail.
 */
function needOf(card: Card, now: Date): TodaySignal | null {
  const urgent = urgentSignal(card, now)
  if (!urgent) return null
  if (failingOpenPull(card.item) || card.signal?.kind === 'checks_failing') return { kind: 'failing' }
  if (urgent.kind === 'needs_me') return { kind: 'review' }
  const due = dueSignal(cardTargetDate(card), now)
  if (urgent.kind === 'overdue') {
    const days = due?.kind === 'overdue' ? due.days : card.parent ? overdueChild(card.parent, now)?.days : undefined
    return days ? { kind: 'late', days } : null
  }
  return due?.kind === 'due_soon' && due.days === 0 ? { kind: 'due_today' } : null
}

interface Row { card: Card; signal: TodaySignal | null }

function typeOf(card: Card): MiniType {
  if (card.row === 'reviews') return 'review'
  if (card.isBug) return 'bug'
  return card.item.kind === 'pr' ? 'pr' : 'issue'
}
const mini = ({ card, signal }: Row): MiniCard => ({
  id: card.item.id, number: card.item.number, title: card.item.title, url: card.item.url, type: typeOf(card), signal,
  project: card.project ? { title: card.project.title, colorIndex: card.project.colorIndex } : null,
})
const column = (lane: MiniLane, cards: MiniCard[]): Column => ({ lane, cards, total: cards.length })

/**
 * The dropdown's mini board. Next and In progress each start with what needs the user, in the order above (within
 * it, overdue bugs before other overdue work and the most overdue first, reviews oldest first), then the rest in
 * board order (bugs, work, reviews). Done is today's finished work, as the weekly recap counts it, newest first;
 * with nothing yet today, yesterday's. The week's, Monday to now, is counted apart, not shown: the board and Standup
 * have it. Every column holds all its cards and scrolls through them.
 */
export function pickColumns(board: Board, items: WorkItem[], now: Date, projects: readonly ProjectMeta[] = []): Columns {
  // Each item once. An item on the board twice keeps the card with the stronger signal (a need over none, then the
  // earlier need in ORDER), in that card's lane; on a tie, the In progress one.
  const open = new Map<string, Row>()
  const strength = (r: Row) => (r.signal ? ORDER.length - ORDER.indexOf(r.signal.kind) : 0)
  for (const lane of ['progress', 'next'] as const) {
    for (const row of ROWS) {
      for (const card of board.cells[row][lane]) {
        const candidate: Row = { card, signal: needOf(card, now) }
        const had = open.get(card.item.id)
        if (!had || strength(candidate) > strength(had)) open.set(card.item.id, candidate)
      }
    }
  }

  const rank = (r: Row) => (r.signal ? ORDER.indexOf(r.signal.kind) : ORDER.length)
  const days = (r: Row) => (r.signal?.kind === 'late' ? r.signal.days : 0)
  const byNeed = (a: Row, b: Row) => rank(a) - rank(b)
    || (a.signal?.kind === 'late' && b.signal?.kind === 'late' ? Number(b.card.isBug) - Number(a.card.isBug) || days(b) - days(a) : 0)
    || (a.signal?.kind === 'review' && b.signal?.kind === 'review'
      ? Date.parse(a.card.item.updatedAt) - Date.parse(b.card.item.updatedAt) : 0)
    || boardIndex(board, a.card) - boardIndex(board, b.card)
  const lane = (l: 'next' | 'progress') => [...open.values()].filter((r) => r.card.lane === l).sort(byNeed).map(mini)

  const all = dedupItems(items)
  // Finished work is no card: its project is the first of its projects the fetch knows.
  const metas = new Map(projects.map((p) => [p.id, p]))
  const projectOf = (i: WorkItem): MiniProject => {
    const meta = i.projectValues.map((v) => metas.get(v.projectId)).find((m) => m !== undefined)
    return meta ? { title: meta.title, colorIndex: meta.colorIndex } : null
  }
  const finished = (from: string, until: Date) => doneThisWeek(all, from, until)
    .sort((a, b) => Date.parse(b.closedAt ?? '') - Date.parse(a.closedAt ?? ''))
    .map((i): MiniCard => ({
      id: i.id, number: i.number, title: i.title, url: i.url, type: i.kind === 'pr' ? 'merged' : 'closed', signal: null,
      project: projectOf(i),
    }))
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const today = finished(localDate(now), now)
  const yesterday = today.length > 0 ? []
    : finished(localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)), new Date(midnight.getTime() - 1))
  const day = today.length === 0 && yesterday.length > 0 ? 'yesterday' : 'today'
  const week = doneThisWeek(all, recapMonday(now), now).length

  return {
    next: column('next', lane('next')), progress: column('progress', lane('progress')),
    done: { ...column('done', day === 'today' ? today : yesterday), day, week },
  }
}

/** What needs the user across Next and In progress, counted by kind in signal order; kinds with none left out. */
export function needsYou(columns: Columns): { kind: TodaySignal['kind']; count: number }[] {
  const cards = [...columns.next.cards, ...columns.progress.cards]
  return ORDER.map((kind) => ({ kind, count: cards.filter((c) => c.signal?.kind === kind).length })).filter((n) => n.count > 0)
}

/** Where a card sits in board order: bugs, work, reviews; Next, then In progress. */
function boardIndex(board: Board, card: Card): number {
  let i = 0
  for (const row of ROWS) {
    for (const lane of ['next', 'progress'] as const) {
      for (const c of board.cells[row][lane]) {
        if (c === card) return i
        i++
      }
    }
  }
  return i
}
