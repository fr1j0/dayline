import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { diffForNotifications, type AppNotification } from '../notify/diff'
import { buildBoard } from '../rules/board'
import type { Snapshot } from './cache'
import type { Settings } from './settings'

const queryKey = (s: Settings) => JSON.stringify([s.mine, s.doneWindowDays])

/** Tells macOS what newly needs the user, comparing each fetch with the one before it. */
export class Notifier {
  /**
   * What needed the user as of the last fetch (each sent at most once), and the query that fetched it. Held in memory
   * only, so the first fetch after launch has nothing to compare with and sends no burst.
   */
  private baseline: { known: Set<string>; query: string } | null = null
  private asked = false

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
    this.deliver(diff.notifications, live).catch(() => console.warn('Could not send notifications'))
  }

  /** The user signed out: the next fetch has nothing to compare with. */
  forget(): void { this.baseline = null }

  /** Sends through macOS; asks for permission the first time it is needed, and stays quiet if refused. */
  private async deliver(list: AppNotification[], live: () => boolean): Promise<void> {
    if (list.length === 0) return
    let granted = await isPermissionGranted()
    if (!granted && !this.asked) {
      this.asked = true
      granted = (await requestPermission()) === 'granted'
    }
    // The user may have signed out while permission was asked.
    if (!granted || !live()) return
    for (const n of list) sendNotification({ title: n.title, body: n.body })
  }
}
