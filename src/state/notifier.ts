import { invoke } from '@tauri-apps/api/core'
import { isPermissionGranted, onAction, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { openUrl } from '@tauri-apps/plugin-opener'
import { diffForNotifications, inOne, type AppNotification, type ShownNotification } from '../notify/diff'
import { buildBoard } from '../rules/board'
import type { Snapshot } from './cache'
import type { NotifyEvery, Settings } from './settings'

const HOUR_MS = 3_600_000
/** How long after one notification the next may come. */
const GAP_MS: Record<NotifyEvery, number> = { refresh: 0, hour: HOUR_MS, fourHours: 4 * HOUR_MS }

const queryKey = (s: Settings) => JSON.stringify([s.mine, s.doneWindowDays])

/** What a click on a notification opens: its pull request or issue on GitHub, else Dayline. */
function openClicked(url: unknown): void {
  const opening = typeof url === 'string' ? openUrl(url) : invoke('dropdown_show')
  opening.catch(() => console.warn('Could not open the notification'))
}

/** Tells macOS what newly needs the user, comparing each fetch with the one before it. */
export class Notifier {
  /**
   * What needed the user as of the last fetch (each sent at most once), and the query that fetched it. Held in memory
   * only, so the first fetch after launch has nothing to compare with and sends no burst.
   */
  private baseline: { known: Set<string>; query: string } | null = null
  /** Found, and waiting for the next notification to be due. */
  private waiting: AppNotification[] = []
  /** When the last one was sent (ms). */
  private sentAt: number | null = null
  private asked = false
  private listening = false

  /**
   * The board covers every project, whatever the filter, and a board fetched for other "mine" settings is no baseline.
   * Sends nothing once `live` says the session that found the changes has ended.
   */
  fetched(snap: Snapshot, s: Settings, now: Date, live: () => boolean): void {
    const board = buildBoard({
      items: snap.items, reviews: snap.reviews, projects: snap.projects, mappings: s.statusMappings,
      filterProjectId: null, doneWindowDays: s.doneWindowDays, today: now,
    })
    const query = queryKey(s)
    const known = this.baseline?.query === query ? this.baseline.known : null
    const diff = diffForNotifications(known, board, s.notifications, snap.viewer)
    this.baseline = { known: diff.known, query }
    // What waited is still told only if it still holds and is still wanted; a new query starts over.
    const kept = known ? this.waiting.filter((n) => diff.known.has(n.id) && s.notifications[n.kind]) : []
    this.waiting = [...kept.filter((k) => !diff.notifications.some((n) => n.id === k.id)), ...diff.notifications]
    if (!s.notify.on) this.waiting = []
    if (document.hasFocus()) this.seen(s)
    if (this.waiting.length === 0) return
    if (this.sentAt !== null && now.getTime() - this.sentAt < GAP_MS[s.notify.every]) return
    this.sentAt = now.getTime()
    const due = this.waiting
    this.waiting = []
    this.deliver(inOne(due), live).catch(() => console.warn('Could not send notifications'))
  }

  /** The user signed out: the next fetch has nothing to compare with. */
  forget(): void {
    this.baseline = null
    this.waiting = []
    this.sentAt = null
  }

  /** The user has the board in view, so what waits is no news, unless they want notifications even then. */
  seen(s: Settings): void { if (!s.notify.whileOpen) this.waiting = [] }

  /** Sends through macOS; asks for permission the first time it is needed, and stays quiet if refused. */
  private async deliver(n: ShownNotification | null, live: () => boolean): Promise<void> {
    if (!n) return
    let granted = await isPermissionGranted()
    if (!granted && !this.asked) {
      this.asked = true
      granted = (await requestPermission()) === 'granted'
    }
    if (granted) await this.listen()
    // The user may have signed out meanwhile.
    if (!granted || !live()) return
    sendNotification({ title: n.title, body: n.body, extra: { url: n.url } })
  }

  /** Clicks are reported only for notifications sent once something listens. Without it they still show. */
  private async listen(): Promise<void> {
    if (this.listening) return
    this.listening = true
    try {
      // The plugin reports a click with the notification inside, which its types leave out.
      await onAction((e) => openClicked((e as { notification?: { extra?: { url?: unknown } } }).notification?.extra?.url))
    } catch {
      this.listening = false
      console.warn('Could not listen for clicks on notifications')
    }
  }
}
