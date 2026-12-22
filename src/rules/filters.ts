import type { Board, Card, Lane, ProjectMeta, RowKind, TimeMode, WeekStart } from '../domain/types'
import { parseQualifier } from './query'
import { matchQualifier, qualifierProblem, type QueryContext } from './queryMatch'
import { knownSize, type CardSize } from './cardSize'
import { cardTargetDate } from './signal'
import { addDays, dayNumber, localDate, weekdayOf, weekOf } from './time'

/** The quick filters, in the order the command bar offers them. */
export const FILTER_KEYS = ['mine', 'assigned', 'created', 'review', 'needsMe', 'bugs', 'dueThisWeek', 'openPull'] as const
export type FilterKey = typeof FILTER_KEYS[number]

export const FILTER_LABEL: Record<FilterKey, string> = {
  mine: 'Mine',
  assigned: 'Assigned to me',
  created: 'Created by me',
  review: 'Review requested',
  needsMe: 'Needs me',
  bugs: 'Bugs only',
  dueThisWeek: 'Due this week',
  openPull: 'Has an open pull request',
}

/**
 * What the expanded view shows: board or table, one project or all (null), the active quick filters, and
 * the card size. The size is not a token in the bar; absent, it is medium (views saved before sizes).
 */
export interface ViewTokens {
  view: 'board' | 'table'; project: string | null; filters: FilterKey[]; size?: CardSize
  /** GitHub filter qualifiers, as the chips show them (`label:bug`); absent means none. */
  query?: string[]
}
/** A named set of tokens. The list's order is the chips' order. */
export interface SavedView extends ViewTokens { id: string; name: string }

/** All projects, my work, Board. Without Mine, the board shows every item of those projects. */
export const BUILT_IN_DEFAULT: ViewTokens = { view: 'board', project: null, filters: ['mine'] }

/** Filters only my own work can pass: they read the reasons it is mine, or are my reviews (see matchesFilter). */
const MY_WORK_ONLY: readonly FilterKey[] = ['mine', 'assigned', 'created', 'review']
/** The view can show other people's work, so it needs the whole board: a costly fetch, never made for nothing. */
export const wantsWholeBoard = (filters: readonly FilterKey[]) => !filters.some((f) => MY_WORK_ONLY.includes(f))

export interface FilterContext {
  /** The board's time mode: Due this week follows the sprint when there is one. */
  mode: TimeMode
  today: Date
  /** For GitHub qualifiers: the board's projects (their field names and iterations), and who "@me" is. */
  projects?: ProjectMeta[]
  viewer?: string
}

/** A review asked of me now (Next), the same rule as the menu-bar dot; re-reviews and submitted ones are not. */
const reviewWaiting = (card: Card) => card.row === 'reviews' && card.lane === 'next'

/**
 * The first day "Due this week" counts from, because due dates look forward: a Monday week counts the current week
 * on a weekday and the coming one on a weekend; a Sunday week counts the current week, and on its last day, a
 * Saturday, the coming one. The week bar looks back instead (browse.ts weekBarStart).
 */
export function dueWeekStart(day: string, start: WeekStart = 'monday'): string {
  const dow = weekdayOf(dayNumber(day))
  if (start === 'sunday') return addDays(day, dow === 6 ? 1 : -dow)
  return addDays(day, dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow)
}

/** The seven days of the due week, or the sprint's first and last day. */
function dueRange(mode: TimeMode, today: Date): [string, string] {
  if (mode.kind === 'sprint') return [mode.start, mode.end]
  const start = dueWeekStart(localDate(today), weekOf(mode).start)
  return [start, addDays(start, 6)]
}

export function matchesFilter(card: Card, key: FilterKey, ctx: FilterContext): boolean {
  const { item } = card
  switch (key) {
    // My work as the board fetched it before the whole board existed: anything with a reason to be mine, my
    // reviews, and a parent whose sub-issues include mine.
    case 'mine': return item.reasons.length > 0 || card.row === 'reviews' || (card.parent?.children.some((c) => c.mine) ?? false)
    case 'assigned': return item.reasons.includes('assigned')
    case 'created': return item.reasons.includes('created')
    case 'review': return reviewWaiting(card)
    case 'needsMe': return card.signal?.kind === 'checks_failing' || card.signal?.kind === 'overdue' || reviewWaiting(card)
    case 'bugs': return card.isBug
    case 'dueThisWeek': {
      // The date the card shows: its own project's.
      const date = cardTargetDate(card)
      if (!date) return false
      const [from, to] = dueRange(ctx.mode, ctx.today)
      return date >= from && date <= to
    }
    case 'openPull': return item.pulls.some((p) => p.state === 'open')
    default: {
      const _exhaustive: never = key
      return _exhaustive
    }
  }
}

const ROWS: RowKind[] = ['bugs', 'work', 'reviews']
const LANES: Lane[] = ['next', 'progress', 'done']

/**
 * The board with only the cards every filter keeps (AND). The menu-bar count stays as it was: the tray
 * dot ignores filters.
 */
export function filterBoard(board: Board, filters: readonly FilterKey[], ctx: FilterContext, query: readonly string[] = []): Board {
  const qctx: QueryContext = { projects: ctx.projects ?? [], viewer: ctx.viewer ?? '', today: ctx.today }
  // A qualifier no project on the board can evaluate stays a chip but filters nothing.
  const qualifiers = query.map(parseQualifier).filter((q) => qualifierProblem(q, qctx) === null)
  if (filters.length === 0 && qualifiers.length === 0) return board
  const keep = (card: Card) => filters.every((f) => matchesFilter(card, f, ctx)) && qualifiers.every((q) => matchQualifier(card, q, qctx))
  const cells = Object.fromEntries(ROWS.map((row) => [
    row, Object.fromEntries(LANES.map((lane) => [lane, board.cells[row][lane].filter(keep)])),
  ])) as Board['cells']
  return { ...board, cells }
}

const laneCounts = (board: Board): Record<Lane, number> => Object.fromEntries(
  LANES.map((lane) => [lane, ROWS.reduce((n, row) => n + board.cells[row][lane].length, 0)]),
) as Record<Lane, number>

/**
 * Per column, how many cards the filters hide, so an empty column can tell "nothing there" from "filtered out".
 * Mine is the baseline, not a hider: it decides what is loaded, so what it leaves out (other people's work) is never
 * counted. Only the other quick filters and the qualifiers count.
 */
export function hiddenCounts(board: Board, filters: readonly FilterKey[], ctx: FilterContext, query: readonly string[] = []): Record<Lane, number> {
  const base = laneCounts(filterBoard(board, filters.filter((f) => f === 'mine'), ctx))
  const shown = laneCounts(filterBoard(board, filters, ctx, query))
  return Object.fromEntries(LANES.map((lane) => [lane, base[lane] - shown[lane]])) as Record<Lane, number>
}

const queryOf = (t: ViewTokens) => t.query ?? []

/** Same view, project, filters, qualifiers and card size; the order of filters and qualifiers does not matter. */
export function sameTokens(a: ViewTokens, b: ViewTokens): boolean {
  return a.view === b.view && a.project === b.project && knownSize(a.size) === knownSize(b.size)
    && a.filters.length === b.filters.length
    && a.filters.every((f) => b.filters.includes(f))
    && queryOf(a).length === queryOf(b).length && queryOf(a).every((q) => queryOf(b).includes(q))
}

/** What the tokens changed from an applied view: the bar shows the view as one chip, and beside it only these. */
export interface ViewDiff {
  edited: boolean; project: boolean; added: FilterKey[]; removed: FilterKey[]
  queryAdded: string[]; queryRemoved: string[]
}

/** How `tokens` differ from `view`: another project, the filters added and taken off (in the filters' own order). */
export function viewDiff(view: ViewTokens, tokens: ViewTokens): ViewDiff {
  return {
    edited: !sameTokens(view, tokens),
    project: view.project !== tokens.project,
    added: FILTER_KEYS.filter((f) => tokens.filters.includes(f) && !view.filters.includes(f)),
    removed: FILTER_KEYS.filter((f) => view.filters.includes(f) && !tokens.filters.includes(f)),
    queryAdded: queryOf(tokens).filter((q) => !queryOf(view).includes(q)),
    queryRemoved: queryOf(view).filter((q) => !queryOf(tokens).includes(q)),
  }
}

/** A name for the current tokens, such as "Acme App, Needs me". */
export function suggestName(tokens: ViewTokens, projects: { id: string; title: string }[]): string {
  const parts: string[] = []
  const project = projects.find((p) => p.id === tokens.project)
  if (project) parts.push(project.title)
  parts.push(...tokens.filters.map((f) => FILTER_LABEL[f]))
  // The first qualifier reads well enough as a name; the rest would make it a sentence.
  if (queryOf(tokens).length > 0) parts.push(queryOf(tokens)[0])
  if (tokens.view === 'table') parts.push('Table')
  return parts.length > 0 ? parts.join(', ') : 'All projects'
}

/**
 * Tokens or a saved view without a project the fetch no longer has (the rest kept), so a stale id never
 * scopes the board to nothing. While no projects are known yet, nothing is dropped.
 */
export function withKnownProject<T extends ViewTokens>(t: T, known: readonly string[]): T {
  if (t.project === null || known.length === 0 || known.includes(t.project)) return t
  return { ...t, project: null }
}

/** Known filter names from a stored value, once each, in their stored order. */
export function knownFilters(value: unknown): FilterKey[] {
  if (!Array.isArray(value)) return []
  return value.filter((f, i): f is FilterKey => FILTER_KEYS.includes(f as FilterKey) && value.indexOf(f) === i)
}

/** Qualifiers from a stored value: trimmed, non-empty strings, once each, in their stored order. */
export function knownQuery(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const q of value) if (typeof q === 'string' && q.trim() !== '' && !out.includes(q.trim())) out.push(q.trim())
  return out
}

/**
 * Saved views from storage: each must have an id and a name; a bad view or project becomes its default,
 * unknown filters and unknown keys are dropped, and a repeated id keeps the first.
 */
export function validViews(value: unknown): SavedView[] {
  if (!Array.isArray(value)) return []
  const out: SavedView[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const v = raw as Record<string, unknown>
    const name = typeof v.name === 'string' ? v.name.trim() : ''
    if (typeof v.id !== 'string' || !v.id || !name || out.some((o) => o.id === v.id)) continue
    if (v.view !== undefined && v.view !== 'board' && v.view !== 'table') continue
    out.push({
      id: v.id, name, view: v.view === 'table' ? 'table' : 'board',
      project: typeof v.project === 'string' ? v.project : null, filters: knownFilters(v.filters),
      size: knownSize(v.size),
      // Only views that have qualifiers carry the key, so views saved before them read back as they were.
      ...(knownQuery(v.query).length > 0 ? { query: knownQuery(v.query) } : {}),
    })
  }
  return out
}

/** One place left (-1) or right (1); at an end it stays. */
export function moveView(views: SavedView[], id: string, dir: -1 | 1): SavedView[] {
  const at = views.findIndex((v) => v.id === id)
  return at < 0 ? views : moveViewTo(views, id, at + dir)
}

/** To a position in the list, clamped to its ends. */
export function moveViewTo(views: SavedView[], id: string, to: number): SavedView[] {
  const at = views.findIndex((v) => v.id === id)
  if (at < 0) return views
  const target = Math.min(Math.max(to, 0), views.length - 1)
  if (target === at) return views
  const rest = views.filter((v) => v.id !== id)
  return [...rest.slice(0, target), views[at], ...rest.slice(target)]
}

const tokensOf = (v: ViewTokens): ViewTokens =>
  ({ view: v.view, project: v.project, filters: [...v.filters], size: knownSize(v.size), ...(queryOf(v).length > 0 ? { query: [...queryOf(v)] } : {}) })

/** At launch: the default view when one is set and still saved, else the last-used tokens and applied view. */
export function openingTokens(
  last: ViewTokens, views: SavedView[], defaultId: string | null, appliedId: string | null,
): { tokens: ViewTokens; applied: string | null } {
  const chosen = views.find((v) => v.id === defaultId)
  if (chosen) return { tokens: tokensOf(chosen), applied: chosen.id }
  return { tokens: last, applied: views.some((v) => v.id === appliedId) ? appliedId : null }
}
