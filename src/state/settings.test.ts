import { describe, it, expect, vi, beforeEach } from 'vitest'

const data = new Map<string, unknown>()
vi.mock('@tauri-apps/plugin-store', () => ({
  load: vi.fn(async () => ({
    get: async (k: string) => data.get(k),
    set: async (k: string, v: unknown) => { data.set(k, v) },
    save: async () => {},
  })),
}))

import { DEFAULT_SETTINGS, loadSettings, mergeSettings, saveSettings } from './settings'

beforeEach(() => data.clear())

describe('DEFAULT_SETTINGS', () => {
  it('has the agreed defaults', () => {
    expect(DEFAULT_SETTINGS.mine).toEqual({
      assigned: true, reviews: true, created: false, mentions: false, teamReviews: false,
    })
    expect(DEFAULT_SETTINGS.doneWindowDays).toBe(7)
    expect(DEFAULT_SETTINGS.tableHiddenColumns).toEqual(['updated'])
    expect(DEFAULT_SETTINGS.theme).toBe('system')
    expect(DEFAULT_SETTINGS.foldedGroups).toEqual([])
    expect(DEFAULT_SETTINGS).not.toHaveProperty('collapsedRows')
    expect(DEFAULT_SETTINGS.pinned).toBe(false)
    expect(DEFAULT_SETTINGS.expanded).toBe(false)
    expect(DEFAULT_SETTINGS.cardSize).toBe('medium')
    expect(DEFAULT_SETTINGS.expandedSize).toBeNull()
    expect(DEFAULT_SETTINGS.weekStart).toBe('monday')
    expect(DEFAULT_SETTINGS.showWeekends).toBe(false)
    expect(DEFAULT_SETTINGS.artworks).toBe(true)
    expect(mergeSettings({ artworks: false })).toMatchObject({ artworks: false })
    expect(mergeSettings({ artworks: 'no' } as never)).toMatchObject({ artworks: true })
  })

  it('keeps a stored week start and weekends switch, and reads anything else as the defaults', () => {
    expect(mergeSettings({ weekStart: 'sunday', showWeekends: true })).toMatchObject({ weekStart: 'sunday', showWeekends: true })
    expect(mergeSettings({ weekStart: 'friday', showWeekends: 'yes' } as never)).toMatchObject({ weekStart: 'monday', showWeekends: false })
  })
})

describe("the sorts of Metrics' two tables", () => {
  it('are none by default, in a file from before them, and for malformed ones', () => {
    const none = { openSort: null, reviewSort: null }
    expect(DEFAULT_SETTINGS).toMatchObject(none)
    expect(mergeSettings({ version: 3, theme: 'dark' })).toMatchObject({ ...none, theme: 'dark' })
    for (const sort of [null, 'number', 3, [], {}, { column: 'number' }, { column: 'colour', dir: 'asc' }, { column: 'for', dir: 'desc' }, { column: 'number', dir: 'up' }, { column: 'toString', dir: 'asc' }]) {
      expect(mergeSettings({ openSort: sort, reviewSort: sort })).toMatchObject(none)
    }
    // A column of the other table is none of this one's.
    expect(mergeSettings({ openSort: { column: 'author', dir: 'asc' }, reviewSort: { column: 'size', dir: 'asc' } })).toMatchObject(none)
  })

  it('come back as they were saved, each its own, none included', async () => {
    for (const saved of [{ openSort: { column: 'size', dir: 'desc' }, reviewSort: null }, { openSort: null, reviewSort: { column: 'waiting', dir: 'asc' } }] as const) {
      await saveSettings({ ...DEFAULT_SETTINGS, ...saved })
      expect(await loadSettings()).toMatchObject(saved)
    }
  })
})

describe("the choice of Metrics' review requests", () => {
  it('is all by default, in a file from before it, and for a malformed one', () => {
    expect(DEFAULT_SETTINGS.reviewFilter).toEqual([])
    for (const reviewFilter of [undefined, null, 'me', 3, {}, [null, 7, '', 'you', 'acme/', '/web', 'a/b/c', 'acme/two words']]) expect(mergeSettings({ version: 3, reviewFilter }).reviewFilter).toEqual([])
  })

  it('keeps what can be read, each once, and comes back as it was saved', async () => {
    expect(mergeSettings({ reviewFilter: ['me', 4, 'acme/platform', 'me', 'team'] }).reviewFilter).toEqual(['me', 'acme/platform', 'team'])
    await saveSettings({ ...DEFAULT_SETTINGS, reviewFilter: ['acme/platform', 'me'] })
    expect((await loadSettings()).reviewFilter).toEqual(['acme/platform', 'me'])
  })
})

describe('the repositories Metrics counts', () => {
  it('are all by default, in a file from before them, and for a malformed one', () => {
    expect(DEFAULT_SETTINGS.metricsScope).toEqual([])
    for (const metricsScope of [undefined, null, 'acme/*', 3, {}, [null, 7, '', 'acme', '*/app', 'acme/', '/app', 'a/b/c', 'acme/two words', 'acme/ap*']]) expect(mergeSettings({ version: 3, metricsScope }).metricsScope).toEqual([])
  })

  it('keep what can be read, each once, and come back as they were saved', async () => {
    expect(mergeSettings({ metricsScope: ['acme/*', 4, 'jo-park/notes.md', 'acme/*'] }).metricsScope).toEqual(['acme/*', 'jo-park/notes.md'])
    expect(mergeSettings({ metricsScope: ['Acme/app', 'acme/APP', 'jo-park/*', 'jo-park/notes'] }).metricsScope).toEqual(['Acme/app', 'jo-park/*'])
    await saveSettings({ ...DEFAULT_SETTINGS, metricsScope: ['jo-park/notes', 'acme/*'] })
    expect((await loadSettings()).metricsScope).toEqual(['jo-park/notes', 'acme/*'])
  })
})

describe('the cycle-time view', () => {
  it('is the grid by default and in a file from before it, or a malformed one; a stored map stays', async () => {
    expect(DEFAULT_SETTINGS.cycleView).toBe('grid')
    expect(mergeSettings({ version: 3, theme: 'dark' })).toMatchObject({ cycleView: 'grid', theme: 'dark' })
    expect(mergeSettings({ cycleView: 'globe' }).cycleView).toBe('grid')
    await saveSettings({ ...DEFAULT_SETTINGS, cycleView: 'map' })
    expect((await loadSettings()).cycleView).toBe('map')
  })
})

describe('the notification settings', () => {
  it('are at most one an hour, and none while Dayline is in use, by default and for settings stored before', () => {
    expect(mergeSettings({ notifications: { checksFailed: true } }).notify).toEqual({ on: true, every: 'hour', whileOpen: false })
  })

  it('keep stored choices, and read a malformed field as its default', () => {
    const stored = { on: false, every: 'fourHours', whileOpen: true }
    expect(mergeSettings({ notify: stored }).notify).toEqual(stored)
    expect(mergeSettings({ notify: { on: 'no', every: 'daily', whileOpen: 1 } }).notify).toEqual({ on: true, every: 'hour', whileOpen: false })
  })
})

describe('the updates settings', () => {
  it('checks automatically and has skipped nothing by default', () => {
    expect(mergeSettings({}).updates).toEqual({ auto: true, skipped: null })
  })

  it('keeps stored choices, and reads a malformed field as its default', () => {
    expect(mergeSettings({ updates: { auto: false, skipped: '0.8.2' } }).updates).toEqual({ auto: false, skipped: '0.8.2' })
    expect(mergeSettings({ updates: { auto: 'yes', skipped: 3 } }).updates).toEqual({ auto: true, skipped: null })
  })
})

describe('the expanded size', () => {
  it('keeps a stored size, raised to the minimum, and reads a malformed one as none', () => {
    expect(mergeSettings({ expandedSize: { w: 1280, h: 800 } }).expandedSize).toEqual({ w: 1280, h: 800 })
    expect(mergeSettings({ expandedSize: { w: 500, h: 400 } }).expandedSize).toEqual({ w: 820, h: 520 })
    expect(mergeSettings({ expandedSize: { w: 'wide', h: 800 } }).expandedSize).toBeNull()
    expect(mergeSettings({ expanded: true }).expandedSize).toBeNull()
  })
})

describe('loadSettings', () => {
  it('keeps a stored card size and reads an unknown one as medium', async () => {
    data.set('settings', { cardSize: 'small' })
    expect((await loadSettings()).cardSize).toBe('small')
    data.set('settings', { cardSize: 'jumbo' })
    expect((await loadSettings()).cardSize).toBe('medium')
  })
  it('opens with the default view\'s card size', async () => {
    data.set('settings', {
      cardSize: 'small', defaultViewId: 'v', savedViews: [{ id: 'v', name: 'Big', view: 'board', project: null, filters: [], size: 'large' }],
    })
    expect((await loadSettings()).cardSize).toBe('large')
  })
  it('saves the card size', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, cardSize: 'large' })
    expect((await loadSettings()).cardSize).toBe('large')
  })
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
  it('keeps folded card groups, and gives older stored settings none', async () => {
    data.set('settings', { theme: 'dark' })
    expect((await loadSettings()).foldedGroups).toEqual([])
    data.set('settings', { foldedGroups: ['reviews'] })
    expect((await loadSettings()).foldedGroups).toEqual(['reviews'])
  })
  it('turns folded board rows into folded groups, so a folded Bugs row folds Bugs in every column', async () => {
    data.set('settings', { collapsedRows: ['bugs', 'reviews'] })
    const s = await loadSettings()
    expect(s.foldedGroups).toEqual(['bugs', 'reviews'])
    expect(s).not.toHaveProperty('collapsedRows')
    // Once groups are stored, they win over a leftover row list.
    data.set('settings', { collapsedRows: ['bugs'], foldedGroups: ['work'] })
    expect((await loadSettings()).foldedGroups).toEqual(['work'])
  })
  it('keeps only known group names in an array, and anything else becomes none', async () => {
    data.set('settings', { foldedGroups: 'bugs' })
    expect((await loadSettings()).foldedGroups).toEqual([])
    data.set('settings', { foldedGroups: { bugs: true } })
    expect((await loadSettings()).foldedGroups).toEqual([])
    data.set('settings', { foldedGroups: ['bugs', 'rows', 3, null, 'reviews'] })
    expect((await loadSettings()).foldedGroups).toEqual(['bugs', 'reviews'])
    data.set('settings', { collapsedRows: 'work' })
    expect((await loadSettings()).foldedGroups).toEqual([])
    data.set('settings', { collapsedRows: ['work', 'swimlane'] })
    expect((await loadSettings()).foldedGroups).toEqual(['work'])
  })
  it('starts version 3 on my work (Mine), no saved views and no default', () => {
    expect(DEFAULT_SETTINGS.version).toBe(3)
    expect(DEFAULT_SETTINGS.filters).toEqual(['mine'])
    expect(DEFAULT_SETTINGS.savedViews).toEqual([])
    expect(DEFAULT_SETTINGS.defaultViewId).toBeNull()
    expect(DEFAULT_SETTINGS.appliedViewId).toBeNull()
  })
  it('migrates version 1 settings: its view and project stay, on my work as before', async () => {
    data.set('settings', { view: 'table', filterProjectId: 'P_a', theme: 'dark' })
    const s = await loadSettings()
    expect(s.version).toBe(3)
    expect(s.view).toBe('table')
    expect(s.filterProjectId).toBe('P_a')
    expect(s.filters).toEqual(['mine'])
  })
  it('adds Mine to version 2 filters and saved views, which held only my work; version 3 keeps them as stored', async () => {
    const savedViews = [{ id: 'v1', name: 'Bugs', view: 'board', project: null, filters: ['bugs'] }]
    data.set('settings', { version: 2, filters: [], savedViews })
    let s = await loadSettings()
    expect(s.filters).toEqual(['mine'])
    expect(s.savedViews[0].filters).toEqual(['mine', 'bugs'])
    data.set('settings', { version: 3, filters: [], savedViews })
    s = await loadSettings()
    expect(s.filters).toEqual([])
    expect(s.savedViews[0].filters).toEqual(['bugs'])
  })
  it('drops unknown keys and validates views, filters and the view ids', async () => {
    data.set('settings', {
      version: 3, legacy: true, filters: ['bugs', 'nope'], view: 'list', filterProjectId: 4,
      savedViews: [{ id: 'v1', name: 'Bugs', view: 'board', project: null, filters: ['bugs'], extra: 1 }, { id: 'v2' }],
      defaultViewId: 'v9', appliedViewId: 'v1',
    })
    const s = await loadSettings()
    expect(s).not.toHaveProperty('legacy')
    expect(s.filters).toEqual(['bugs'])
    expect(s.view).toBe('board')
    expect(s.filterProjectId).toBeNull()
    expect(s.savedViews).toEqual([{ id: 'v1', name: 'Bugs', view: 'board', project: null, filters: ['bugs'], size: 'medium' }])
    expect(s.defaultViewId).toBeNull()
    expect(s.appliedViewId).toBe('v1')
  })
  it('opens on the default view when one is set, else on the last-used tokens', async () => {
    const savedViews = [{ id: 'v1', name: 'Acme bugs', view: 'table', project: 'P_a', filters: ['bugs'] }]
    data.set('settings', { version: 3, view: 'board', filterProjectId: null, filters: ['needsMe'], savedViews, defaultViewId: 'v1' })
    let s = await loadSettings()
    expect([s.view, s.filterProjectId, s.filters, s.appliedViewId]).toEqual(['table', 'P_a', ['bugs'], 'v1'])
    data.set('settings', { version: 3, view: 'table', filterProjectId: 'P_b', filters: ['needsMe'], savedViews })
    s = await loadSettings()
    expect([s.view, s.filterProjectId, s.filters, s.appliedViewId]).toEqual(['table', 'P_b', ['needsMe'], null])
  })
  it('keeps the qualifiers as strings, and opens with the default view\'s', async () => {
    data.set('settings', { version: 3, query: ['label:bug', 3] })
    expect((await loadSettings()).query).toEqual(['label:bug'])
    data.set('settings', { version: 3 })
    expect((await loadSettings()).query).toEqual([])
    const savedViews = [{ id: 'v1', name: 'Bugs', view: 'board', project: null, filters: [], query: ['is:pr'] }]
    data.set('settings', { version: 3, query: ['label:bug'], savedViews, defaultViewId: 'v1' })
    expect((await loadSettings()).query).toEqual(['is:pr'])
  })
  it('round-trips through saveSettings', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, view: 'table' })
    expect((await loadSettings()).view).toBe('table')
  })
})

describe('table columns', () => {
  it('maps a hidden PR column from before the split onto both Pull request and Checks', () => {
    expect(mergeSettings({ tableHiddenColumns: ['pull', 'updated'] }).tableHiddenColumns).toEqual(['prs', 'checks', 'updated'])
    expect(mergeSettings({ tableHiddenColumns: ['updated'] }).tableHiddenColumns).toEqual(['updated'])
    expect(mergeSettings({ tableHiddenColumns: ['checks'] }).tableHiddenColumns).toEqual(['checks'])
  })
})
