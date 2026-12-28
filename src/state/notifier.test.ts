import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkItem } from '../domain/types'
import type { Snapshot } from './cache'
import { DEFAULT_SETTINGS, type Settings } from './settings'

const { sent, opened, invoked, clicks } = vi.hoisted(() => ({
  sent: [] as { title: string; body: string; extra?: Record<string, unknown> }[], opened: [] as string[], invoked: [] as string[],
  clicks: { on: null as null | ((n: unknown) => void), listens: 0, fails: false },
}))
vi.mock('@tauri-apps/plugin-notification', () => ({
  isPermissionGranted: async () => true, requestPermission: async () => 'granted',
  sendNotification: (n: (typeof sent)[number]) => { sent.push(n) },
  onAction: async (cb: (n: unknown) => void) => {
    clicks.listens += 1
    if (clicks.fails) throw new Error('no listener')
    clicks.on = cb
  },
}))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: async (url: string) => { opened.push(url) } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string) => { invoked.push(cmd) } }))
import { Notifier } from './notifier'

const now = new Date(2026, 11, 16, 10)
const review = (number: number) => ({
  pr: {
    id: `PR_${number}`, kind: 'pr', number, repo: 'acme/app', title: 'Seed data', url: `https://github.com/acme/app/pull/${number}`,
    state: 'open', closedReason: null, closedAt: null, updatedAt: now.toISOString(), issueType: null, labels: [], reasons: ['review'],
    projectValues: [], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [], people: [],
  } satisfies WorkItem as WorkItem,
  reviewState: 'requested' as const, requestedBy: 'sam-lee', submittedAt: null,
})
const snap = (...numbers: number[]) => ({ items: [], reviews: numbers.map(review), projects: [], viewer: 'jo-park' }) as unknown as Snapshot
const settle = () => new Promise((r) => setTimeout(r))

describe('Notifier', () => {
  let notifier: Notifier
  let settings: Settings
  /** A fetch `minutes` after the first. */
  const fetchedAt = async (minutes: number, ...numbers: number[]) => {
    notifier.fetched(snap(...numbers), settings, new Date(now.getTime() + minutes * 60_000), () => true)
    await settle()
  }
  const fetched = (...numbers: number[]) => fetchedAt(0, ...numbers)
  const pace = (notify: Partial<Settings['notify']>) => { settings = { ...DEFAULT_SETTINGS, notify: { ...DEFAULT_SETTINGS.notify, ...notify } } }
  const using = (on: boolean) => vi.spyOn(document, 'hasFocus').mockReturnValue(on)
  /** What the plugin reports for a click: the notification as it was sent. */
  const click = async (n = sent[sent.length - 1]) => { clicks.on!({ actionId: 'tap', inputValue: null, notification: n }); await settle() }
  beforeEach(() => {
    sent.length = opened.length = invoked.length = 0
    Object.assign(clicks, { on: null, listens: 0, fails: false })
    notifier = new Notifier()
    pace({ every: 'refresh' })
    using(false)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('sends one notification for each fetch, however much it found', async () => {
    await fetched()
    await fetched(1, 2, 3)
    expect(sent.map((n) => [n.title, n.body])).toEqual([['3 things need you', '3 reviews requested']])
  })

  it('opens the pull request a click is about', async () => {
    await fetched()
    await fetched(7)
    await click()
    expect(opened).toEqual(['https://github.com/acme/app/pull/7'])
    expect(invoked).toEqual([])
  })

  it('opens Dayline from one that sums several up', async () => {
    await fetched()
    await fetched(1, 2)
    await click()
    expect(opened).toEqual([])
    expect(invoked).toEqual(['dropdown_show'])
  })

  it('listens for clicks once, before the first one is sent, and still sends when it cannot', async () => {
    await fetched()
    expect(clicks.listens).toBe(0)
    clicks.fails = true
    await fetched(1)
    expect(sent).toHaveLength(1)
    clicks.fails = false
    await fetched(1, 2)
    await fetched(1, 2, 3)
    expect(clicks.listens).toBe(2)
    expect(sent).toHaveLength(3)
  })

  it('sends at most one an hour, and sums up in the next what came between', async () => {
    pace({ every: 'hour' })
    await fetchedAt(0)
    await fetchedAt(5, 1)
    await fetchedAt(10, 1, 2)
    await fetchedAt(20, 1, 2, 3)
    expect(sent.map((n) => n.title)).toEqual(['Review requested'])
    await fetchedAt(65, 1, 2, 3)
    expect(sent.map((n) => n.title)).toEqual(['Review requested', '2 things need you'])
    await fetchedAt(130, 1, 2, 3)
    expect(sent).toHaveLength(2)
  })

  it('waits four hours when asked to', async () => {
    pace({ every: 'fourHours' })
    await fetchedAt(0)
    await fetchedAt(5, 1)
    await fetchedAt(180, 1, 2)
    expect(sent).toHaveLength(1)
    await fetchedAt(245, 1, 2)
    expect(sent).toHaveLength(2)
  })

  it('leaves out what was dealt with, or switched off, while it waited', async () => {
    pace({ every: 'hour' })
    await fetchedAt(0)
    await fetchedAt(5, 1)
    await fetchedAt(10, 1, 2, 3)
    await fetchedAt(65, 1, 3)
    expect(sent[1].body).toBe('#3 Seed data, from sam-lee')
    await fetchedAt(70, 1, 3, 4)
    settings = { ...settings, notifications: { ...settings.notifications, reviewRequested: false } }
    await fetchedAt(130, 1, 3, 4)
    expect(sent).toHaveLength(2)
  })

  it('sends nothing while Dayline is in use, nor later what was on the board then', async () => {
    await fetched()
    using(true)
    await fetched(1)
    using(false)
    await fetched(1)
    expect(sent).toEqual([])
    await fetched(1, 2)
    expect(sent).toHaveLength(1)
  })

  it('drops what waits once Dayline is opened', async () => {
    pace({ every: 'hour' })
    await fetchedAt(0)
    await fetchedAt(5, 1)
    await fetchedAt(10, 1, 2)
    notifier.seen(settings)
    await fetchedAt(65, 1, 2)
    expect(sent).toHaveLength(1)
  })

  it('sends while Dayline is in use when asked to', async () => {
    pace({ every: 'refresh', whileOpen: true })
    await fetched()
    using(true)
    await fetched(1)
    expect(sent).toHaveLength(1)
  })

  it('sends nothing when switched off, and no backlog when switched on again', async () => {
    pace({ on: false, every: 'refresh' })
    await fetched()
    await fetched(1)
    pace({ every: 'refresh' })
    await fetched(1)
    expect(sent).toEqual([])
    await fetched(1, 2)
    expect(sent).toHaveLength(1)
  })
})
