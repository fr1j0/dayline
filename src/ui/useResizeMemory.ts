import { useEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { knownExpandedSize, type WindowSize } from '../rules/windowSize'

/** A resize has ended once the window has kept its size this long. */
export const RESIZE_SETTLE_MS = 300

/** What the Rust side reports once a resize has gone still: the mouse still held mid-drag, or the size settled. */
type Resized = { kind: 'held' } | { kind: 'settled'; width: number; height: number }

/**
 * Remembers the size the user drags the expanded dropdown to. Once a resize has been still for
 * RESIZE_SETTLE_MS, the Rust side settles the window (within its limits, back under the icon) and returns the
 * size, which is saved when it differs from `stored`. While the mouse is still held the drag has only paused:
 * nothing moves, and the page asks again after another RESIZE_SETTLE_MS. Dayline's own resizes (expanding, a
 * smaller display) come back as none, so they never overwrite the size. Collapsed, nothing listens, so
 * collapsing keeps it too.
 */
export function useResizeMemory(expanded: boolean, stored: WindowSize | null, save: (size: WindowSize) => void): void {
  const latest = useRef({ stored, save })
  latest.current = { stored, save }

  useEffect(() => {
    if (!expanded) return
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let off: (() => void) | null = null
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(settled, RESIZE_SETTLE_MS)
    }
    const settled = () => {
      invoke<Resized | null>('dropdown_resized').then((r) => {
        if (gone || !r) return
        if (r.kind === 'held') { later(); return }
        const next = knownExpandedSize({ w: r.width, h: r.height })
        const { stored: was, save: keep } = latest.current
        if (!next || (was && was.w === next.w && was.h === next.h)) return
        keep(next)
      }).catch(() => console.warn('Could not remember the window size'))
    }
    getCurrentWindow().onResized(later).then((u) => { if (gone) u(); else off = u }).catch(() => {})
    return () => {
      gone = true
      clearTimeout(timer)
      off?.()
    }
  }, [expanded])
}
