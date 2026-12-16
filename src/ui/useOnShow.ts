import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'

/** The event the Rust side sends each time it shows the dropdown (tray click, ⌘⇧M, reopening the app). */
export const DROPDOWN_SHOWN = 'dropdown-shown'
/** A show's visibilitychange and its event arrive close together; within this, the second is the same show. */
const SAME_SHOW_MS = 1000

/**
 * Runs `onShow` each time the dropdown shows. The Rust side's dropdown-shown event is the signal;
 * visibilitychange (hidden, then visible) is only a fallback, and a show that sends both runs it once.
 * Focus alone changes nothing, so a pinned dropdown that only gains focus is not a show.
 */
export function useOnShow(onShow: () => void): void {
  const latest = useRef(onShow)
  useEffect(() => { latest.current = onShow })
  useEffect(() => {
    const run = () => latest.current()
    let hidden = document.visibilityState === 'hidden'
    // When the last run came from visibilitychange, so the event for the same show can be skipped.
    let ranOnVisible = -Infinity
    const onShown = () => {
      hidden = false // this show's visibilitychange, if it comes later, is the same show
      if (performance.now() - ranOnVisible < SAME_SHOW_MS) { ranOnVisible = -Infinity; return }
      run()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hidden = true; return }
      if (!hidden) return
      hidden = false
      ranOnVisible = performance.now()
      run()
    }
    let unlisten: (() => void) | null = null
    let gone = false
    listen(DROPDOWN_SHOWN, onShown)
      .then((off) => { if (gone) off(); else unlisten = off })
      .catch(() => {}) // outside Tauri (the preview) visibilitychange alone does it
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      gone = true
      unlisten?.()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
}
