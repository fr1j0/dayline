import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart'
import { useCallback, useEffect, useRef, useState } from 'react'

/** What the hook needs from macOS: the plugin in the app, a fake in tests. */
export interface LoginItemApi {
  isEnabled(): Promise<boolean>
  enable(): Promise<void>
  disable(): Promise<void>
}

export interface LoginItemControl {
  /** Whether Dayline opens at login; null until macOS says, or when it cannot be read. */
  on: boolean | null
  /** The last change did not work. */
  failed: boolean
  set(on: boolean): void
}

const pluginApi: LoginItemApi = { isEnabled, enable, disable }

/**
 * Whether Dayline opens at login. The Mac holds the answer, not Dayline's settings, as it can change outside the app:
 * it is read each time Settings opens. A change shows at once, and goes back when it does not work.
 */
export function useLoginItem(open: boolean, api: LoginItemApi = pluginApi): LoginItemControl {
  const [on, setOn] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  // Each read and each change takes the next number: an answer that is no longer the latest is dropped.
  const latest = useRef(0)

  useEffect(() => {
    if (!open) return
    const mine = ++latest.current
    setFailed(false)
    api.isEnabled().then(
      (v) => { if (latest.current === mine) setOn(v) },
      () => { if (latest.current === mine) setOn(null) },
    )
  }, [open, api])

  const set = useCallback((next: boolean) => {
    const mine = ++latest.current
    setOn(next)
    setFailed(false)
    ;(next ? api.enable() : api.disable()).catch(() => {
      if (latest.current !== mine) return
      setOn(!next)
      setFailed(true)
    })
  }, [api])

  return { on, failed, set }
}
