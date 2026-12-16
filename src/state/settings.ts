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
  /** Board rows folded to a single line. */
  collapsedRows: RowKind[]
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
  collapsedRows: [],
  pinned: false,
  expanded: false,
}

type StoredSettings = Partial<Omit<Settings, 'mine' | 'notifications'>> & {
  mine?: Partial<MineSettings>
  notifications?: Partial<Settings['notifications']>
}

/** Stored values win; nested groups merge key by key so a new key gets its default. */
export function mergeSettings(stored: StoredSettings | undefined | null): Settings {
  if (!stored) return DEFAULT_SETTINGS
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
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
