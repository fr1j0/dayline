import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkItem } from '../domain/types'
import type { Snapshot } from './cache'
import { DEFAULT_SETTINGS } from './settings'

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
  const fetched = async (...numbers: number[]) => { notifier.fetched(snap(...numbers), DEFAULT_SETTINGS, now, () => true); await settle() }
  /** What the plugin reports for a click: the notification as it was sent. */
  const click = async (n = sent[sent.length - 1]) => { clicks.on!({ actionId: 'tap', inputValue: null, notification: n }); await settle() }
  beforeEach(() => {
    sent.length = opened.length = invoked.length = 0
    Object.assign(clicks, { on: null, listens: 0, fails: false })
    notifier = new Notifier()
  })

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
})
