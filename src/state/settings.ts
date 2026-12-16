import { load } from '@tauri-apps/plugin-store'
import type { MineSettings, RowKind, StatusMappings } from '../domain/types'

export interface Settings {
  mine: MineSettings
  doneWindowDays: number
  statusMappings: StatusMappings
  notifications: { checksFailed: boolean; reviewRequested: boolean; overdue: boolean }
  theme: 'system' | 'light' | 'dark'
  view: 'board' | 'table'
  tableHiddenColumns: string[]
  filterProjectId: string | null
  /** Card groups folded to their heading line, in every column of the board. */
  foldedGroups: RowKind[]
  /** The dropdown stays open when the user clicks elsewhere. */
  pinned: boolean
  /** The dropdown shows the full app rather than "Your day"; kept between openings and launches. */
  expanded: boolean
}

export const SETTINGS_FILE = 'settings.json'
export const SETTINGS_KEY = 'settings'

export const DEFAULT_SETTINGS: Settings = {
  mine: { assigned: true, reviews: true, created: false, mentions: false, teamReviews: false },
  doneWindowDays: 7,
  statusMappings: {},
  notifications: { checksFailed: true, reviewRequested: true, overdue: true },
  theme: 'system',
  view: 'board',
  tableHiddenColumns: ['updated'],
  filterProjectId: null,
  foldedGroups: [],
  pinned: false,
  expanded: false,
}

type StoredSettings = Partial<Omit<Settings, 'mine' | 'notifications'>> & {
  mine?: Partial<MineSettings>
  notifications?: Partial<Settings['notifications']>
  /** Before groups, the board folded whole rows; each folded row becomes that group folded. */
  collapsedRows?: RowKind[]
}

/** Stored values win; nested groups merge key by key so a new key gets its default. */
export function mergeSettings(stored: StoredSettings | undefined | null): Settings {
  if (!stored) return DEFAULT_SETTINGS
  const { collapsedRows, ...rest } = stored
  return {
    ...DEFAULT_SETTINGS,
    ...rest,
    foldedGroups: rest.foldedGroups ?? collapsedRows ?? DEFAULT_SETTINGS.foldedGroups,
    mine: { ...DEFAULT_SETTINGS.mine, ...stored.mine },
    notifications: { ...DEFAULT_SETTINGS.notifications, ...stored.notifications },
  }
}

const openStore = () => load(SETTINGS_FILE, { defaults: {}, autoSave: false })

export async function loadSettings(): Promise<Settings> {
  const store = await openStore()
  return mergeSettings(await store.get<StoredSettings>(SETTINGS_KEY))
}

export async function saveSettings(s: Settings): Promise<void> {
  const store = await openStore()
  await store.set(SETTINGS_KEY, s)
  await store.save()
}
