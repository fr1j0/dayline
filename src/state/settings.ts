import { load } from '@tauri-apps/plugin-store'
import type { MineSettings, RowKind, StatusMappings, WeekStart } from '../domain/types'
import { knownSize, type CardSize } from '../rules/cardSize'
import { tidyScope } from '../rules/scope'
import { OPEN_FIRST, REVIEW_FIRST, type OpenColumn, type ReviewColumn, type Sort, type SortDir } from '../rules/engineering'
import { knownFilters, knownQuery, openingTokens, validViews, type FilterKey, type SavedView } from '../rules/filters'
import { knownExpandedSize, type WindowSize } from '../rules/windowSize'

/** At most one notification: each refresh, an hour, or every four hours. */
export type NotifyEvery = 'refresh' | 'hour' | 'fourHours'

export interface Settings {
  /** The stored shape's version; older shapes are migrated on load. */
  version: 3
  mine: MineSettings
  doneWindowDays: number
  statusMappings: StatusMappings
  notifications: { checksFailed: boolean; reviewRequested: boolean; reviewed: boolean; overdue: boolean }
  /** Whether any are sent, how often at most, and whether they come while Dayline is in use, its board in view. */
  notify: { on: boolean; every: NotifyEvery; whileOpen: boolean }
  theme: 'system' | 'light' | 'dark'
  view: 'board' | 'table'
  tableHiddenColumns: string[]
  filterProjectId: string | null
  /** The active quick filters; with `view` and `filterProjectId`, the command bar's tokens. */
  filters: FilterKey[]
  /** The GitHub filter qualifiers in the command bar, as their chips show them. */
  query: string[]
  /** Named token sets, in chip order. */
  savedViews: SavedView[]
  /** The saved view Dayline opens with; null opens on the last-used tokens. */
  defaultViewId: string | null
  /** The saved view the tokens came from, if any. */
  appliedViewId: string | null
  /** How much each card shows in the expanded view; a view token, kept between launches and in saved views. */
  cardSize: CardSize
  /** Card groups folded to their heading line, in every column of the board. */
  foldedGroups: RowKind[]
  /** The dropdown stays open when the user clicks elsewhere. */
  pinned: boolean
  /** The dropdown shows the full app rather than "Your day"; kept between openings and launches. */
  expanded: boolean
  /** The expanded dropdown's size, in points, once the user has resized it; null opens at the default. */
  expandedSize: WindowSize | null
  /** How Standup shows the week: the teleprompter (the default) or one card at a time. */
  standupView: 'prompter' | 'cards'
  /** How Metrics draws the cycle times: a grid of counts (the default) or a map of where they cluster. */
  cycleView: 'grid' | 'map'
  /** What Metrics' two tables are sorted by; null leaves each its own order. */
  openSort: Sort<OpenColumn> | null
  reviewSort: Sort<ReviewColumn> | null
  /** Whose review requests Metrics lists: `me` and teams as `org/slug`; empty for all. */
  reviewFilter: string[]
  /** The repositories Metrics counts: `owner/repo`, or `owner/*` for an owner's; empty for all. */
  metricsScope: string[]
  /** The day the week starts on, for the week bar, "this week" and Standup. */
  weekStart: WeekStart
  /** The week bar shows Saturday and Sunday too; today always shows. */
  showWeekends: boolean
  /** A board column with room to spare under its groups shows a picture there. */
  artworks: boolean
  /** Dayline checks for new versions on its own; the version dismissed with Later stays hidden until a newer one. */
  updates: { auto: boolean; skipped: string | null }
}

export const SETTINGS_FILE = 'settings.json'
export const SETTINGS_KEY = 'settings'

export const DEFAULT_SETTINGS: Settings = {
  version: 3,
  mine: { assigned: true, reviews: true, created: false, mentions: false, teamReviews: false },
  doneWindowDays: 7,
  statusMappings: {},
  // Only what a person asks for or answers: the board and the menu bar's dot already show failing checks and overdue work.
  notifications: { checksFailed: false, reviewRequested: true, reviewed: true, overdue: false },
  notify: { on: true, every: 'hour', whileOpen: false },
  theme: 'system',
  view: 'board',
  tableHiddenColumns: ['updated'],
  standupView: 'prompter',
  cycleView: 'grid',
  openSort: null,
  reviewSort: null,
  reviewFilter: [],
  metricsScope: [],
  filterProjectId: null,
  filters: ['mine'],
  query: [],
  savedViews: [],
  defaultViewId: null,
  appliedViewId: null,
  cardSize: 'medium',
  foldedGroups: [],
  pinned: false,
  expanded: false,
  expandedSize: null,
  weekStart: 'monday',
  showWeekends: false,
  artworks: true,
  updates: { auto: true, skipped: null },
}

type StoredSettings = Partial<Record<string, unknown>> & {
  mine?: Partial<MineSettings>
  notifications?: Partial<Settings['notifications']>
  /** Before groups, the board folded whole rows; each folded row becomes that group folded. */
  collapsedRows?: RowKind[]
}

const GROUP_KINDS: readonly RowKind[] = ['bugs', 'work', 'reviews']

/** A stored group list, keeping only known group names; anything that is not an array is none. */
function knownGroups(value: unknown): RowKind[] {
  if (!Array.isArray(value)) return []
  return value.filter((k): k is RowKind => GROUP_KINDS.includes(k as RowKind))
}

const PLAIN_KEYS = [
  'doneWindowDays', 'statusMappings', 'theme', 'tableHiddenColumns', 'pinned', 'expanded',
] as const satisfies readonly (keyof Settings)[]

/** The table's PR column became two, Pull request and Checks: a hidden PR column hides both. */
function migrateColumns(cols: string[]): string[] {
  return [...new Set(cols.flatMap((c) => (c === 'pull' ? ['prs', 'checks'] : [c])))]
}

/** Stored notification choices, field by field: anything malformed is that field's default. */
function knownNotify(value: unknown): Settings['notify'] {
  const v = (value ?? {}) as { on?: unknown; every?: unknown; whileOpen?: unknown }
  return {
    on: v.on !== false,
    every: v.every === 'refresh' || v.every === 'fourHours' ? v.every : DEFAULT_SETTINGS.notify.every,
    whileOpen: v.whileOpen === true,
  }
}

/** Stored update choices, field by field: anything malformed is that field's default. */
function knownUpdates(value: unknown): Settings['updates'] {
  const v = (value ?? {}) as { auto?: unknown; skipped?: unknown }
  return {
    auto: typeof v.auto === 'boolean' ? v.auto : DEFAULT_SETTINGS.updates.auto,
    skipped: typeof v.skipped === 'string' && v.skipped ? v.skipped : null,
  }
}

/** A stored sort by one of the columns there are, else none. */
function knownSort<C extends string>(value: unknown, columns: Record<C, SortDir>): Sort<C> | null {
  const { column, dir } = (value ?? {}) as { column?: unknown; dir?: unknown }
  if (typeof column !== 'string' || !Object.keys(columns).includes(column) || (dir !== 'asc' && dir !== 'desc')) return null
  return { column: column as C, dir }
}

/** The strings of a stored list that read as they should, each once. */
const knownStrings = (value: unknown, form: RegExp): string[] => (
  Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && form.test(v)))] : [])

const idOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null)

/**
 * Stored values win, for known keys only: unknown keys are dropped. Nested groups merge key by key so a
 * new key gets its default. Version 1 had no filters or saved views; they start empty. Before version 3 the board
 * held only my work, so Mine is added to the stored filters and to each saved view.
 */
export function mergeSettings(stored: StoredSettings | undefined | null): Settings {
  if (!stored) return DEFAULT_SETTINGS
  const plain: Partial<Settings> = {}
  for (const key of PLAIN_KEYS) {
    if (stored[key] !== undefined) Object.assign(plain, { [key]: stored[key] })
  }
  // Before version 3 the board held only my work: Mine joins every stored set of filters, so nothing shown changes.
  const before3 = typeof stored.version !== 'number' || stored.version < 3
  const withMine = (f: FilterKey[]): FilterKey[] => (before3 && !f.includes('mine') ? ['mine', ...f] : f)
  const savedViews = validViews(stored.savedViews).map((v) => ({ ...v, filters: withMine(v.filters) }))
  const known = (id: unknown) => { const v = idOrNull(id); return savedViews.some((s) => s.id === v) ? v : null }
  return {
    ...DEFAULT_SETTINGS,
    ...plain,
    view: stored.view === 'table' ? 'table' : 'board',
    standupView: stored.standupView === 'cards' ? 'cards' : 'prompter',
    cycleView: stored.cycleView === 'map' ? 'map' : 'grid',
    openSort: knownSort(stored.openSort, OPEN_FIRST),
    reviewSort: knownSort(stored.reviewSort, REVIEW_FIRST),
    metricsScope: tidyScope(knownStrings(stored.metricsScope, /^[^\s/*]+\/(\*|[^\s/*]+)$/)),
    reviewFilter: knownStrings(stored.reviewFilter, /^(me|team|[^\s/]+\/[^\s/]+)$/),
    weekStart: stored.weekStart === 'sunday' ? 'sunday' : 'monday',
    showWeekends: stored.showWeekends === true,
    artworks: stored.artworks !== false,
    filterProjectId: idOrNull(stored.filterProjectId),
    filters: withMine(knownFilters(stored.filters)),
    query: knownQuery(stored.query),
    savedViews,
    defaultViewId: known(stored.defaultViewId),
    appliedViewId: known(stored.appliedViewId),
    cardSize: knownSize(stored.cardSize),
    tableHiddenColumns: Array.isArray(plain.tableHiddenColumns)
      ? migrateColumns(plain.tableHiddenColumns) : DEFAULT_SETTINGS.tableHiddenColumns,
    expandedSize: knownExpandedSize(stored.expandedSize),
    foldedGroups: knownGroups(stored.foldedGroups !== undefined ? stored.foldedGroups : stored.collapsedRows),
    mine: { ...DEFAULT_SETTINGS.mine, ...stored.mine },
    notifications: { ...DEFAULT_SETTINGS.notifications, ...stored.notifications },
    notify: knownNotify(stored.notify),
    updates: knownUpdates(stored.updates),
  }
}

/** At launch the default view, if any, sets the tokens; otherwise the last-used ones stay. */
export function withOpeningView(s: Settings): Settings {
  const last = { view: s.view, project: s.filterProjectId, filters: s.filters, size: s.cardSize, query: s.query }
  const { tokens, applied } = openingTokens(last, s.savedViews, s.defaultViewId, s.appliedViewId)
  return {
    ...s, view: tokens.view, filterProjectId: tokens.project, filters: tokens.filters, query: tokens.query ?? [], cardSize: knownSize(tokens.size),
    appliedViewId: applied,
  }
}

const openStore = () => load(SETTINGS_FILE, { defaults: {}, autoSave: false })

export async function loadSettings(): Promise<Settings> {
  const store = await openStore()
  return withOpeningView(mergeSettings(await store.get<StoredSettings>(SETTINGS_KEY)))
}

export async function saveSettings(s: Settings): Promise<void> {
  const store = await openStore()
  await store.set(SETTINGS_KEY, s)
  await store.save()
}
