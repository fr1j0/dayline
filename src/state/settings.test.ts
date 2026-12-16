import { describe, it, expect, vi, beforeEach } from 'vitest'

const data = new Map<string, unknown>()
vi.mock('@tauri-apps/plugin-store', () => ({
  load: vi.fn(async () => ({
    get: async (k: string) => data.get(k),
    set: async (k: string, v: unknown) => { data.set(k, v) },
    save: async () => {},
  })),
}))

import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings'

beforeEach(() => data.clear())

describe('DEFAULT_SETTINGS', () => {
  it('has the agreed defaults', () => {
    expect(DEFAULT_SETTINGS.mine).toEqual({
      assigned: true, reviews: true, created: false, mentions: false, teamReviews: false,
    })
    expect(DEFAULT_SETTINGS.doneWindowDays).toBe(7)
    expect(DEFAULT_SETTINGS.tableHiddenColumns).toEqual(['updated'])
    expect(DEFAULT_SETTINGS.theme).toBe('system')
    expect(DEFAULT_SETTINGS.collapsedRows).toEqual([])
    expect(DEFAULT_SETTINGS.pinned).toBe(false)
    expect(DEFAULT_SETTINGS.expanded).toBe(false)
  })
})

describe('loadSettings', () => {
  it('returns defaults when nothing is stored', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS)
  })
  it('merges a stored partial object over the defaults', async () => {
    data.set('settings', { theme: 'dark', mine: { created: true } })
    const s = await loadSettings()
    expect(s.theme).toBe('dark')
    expect(s.mine).toEqual({ assigned: true, reviews: true, created: true, mentions: false, teamReviews: false })
    expect(s.doneWindowDays).toBe(7)
    expect(s.notifications).toEqual(DEFAULT_SETTINGS.notifications)
  })
  it('keeps folded board rows, and gives older stored settings none', async () => {
    data.set('settings', { theme: 'dark' })
    expect((await loadSettings()).collapsedRows).toEqual([])
    data.set('settings', { collapsedRows: ['reviews'] })
    expect((await loadSettings()).collapsedRows).toEqual(['reviews'])
  })
  it('round-trips through saveSettings', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, view: 'table' })
    expect((await loadSettings()).view).toBe('table')
  })
})
