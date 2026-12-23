import { listen } from '@tauri-apps/api/event'

/** The sync timer's tick. While the window is open, every tick syncs. */
export const REFRESH_MS = 300_000
/** The Rust side's own tick, as often: macOS 13 pauses a hidden page's timers, and this wakes it. */
export const SYNC_BEAT = 'sync-beat'
/** Sent every other second for a while after a beat: a hidden page sleeps again within seconds, its sync half done. */
export const STAY_AWAKE = 'stay-awake'
/** A tick this soon after another is the same one, from the other clock. */
const SAME_TICK_MS = REFRESH_MS - 30_000
/** While the window is hidden, the timer syncs only this often: the menu-bar dot stays current for half the cost. */
export const HIDDEN_REFRESH_MS = 600_000
/** A show (the window takes focus) this soon after the last good fetch uses the board as it is. */
export const FOCUS_FLOOR_MS = 180_000

const since = (at: number | null) => (at === null ? Infinity : Date.now() - at)

/**
 * Refreshes on a timer and each time the dropdown opens (it takes focus), until the function it returns is called. A show
 * within three minutes of the last good fetch uses the board as it is; after a failed one it retries, as it does when the
 * network comes back. Hidden, the timer skips every other tick: a tick syncs only when the last fetch finished over half
 * a hidden period's worth past the tick before.
 */
export function startSyncTimer(sync: { refresh(): void; lastFinished: number | null; lastGood: number | null }): () => void {
  let ticked: number | null = null
  // The page's timer and the Rust side's beat both call it; whichever is first counts, and the other is skipped.
  const tick = () => {
    if (since(ticked) < SAME_TICK_MS) return
    ticked = Date.now()
    if (!document.hasFocus() && since(sync.lastFinished) < HIDDEN_REFRESH_MS - REFRESH_MS / 2) return
    sync.refresh()
  }
  const timer = setInterval(tick, REFRESH_MS)
  const offs: (() => void)[] = []
  let gone = false
  const hear = (event: string, run: () => void) => {
    listen(event, run)
      .then((off) => { if (gone) off(); else offs.push(off) })
      .catch(() => {}) // outside Tauri the timer alone does it
  }
  hear(SYNC_BEAT, tick)
  hear(STAY_AWAKE, () => {}) // its arrival is all it is for
  const onShow = () => { if (since(sync.lastGood) >= FOCUS_FLOOR_MS) sync.refresh() }
  window.addEventListener('focus', onShow)
  window.addEventListener('online', onShow)
  return () => {
    gone = true
    offs.forEach((off) => off())
    clearInterval(timer)
    window.removeEventListener('focus', onShow)
    window.removeEventListener('online', onShow)
  }
}
