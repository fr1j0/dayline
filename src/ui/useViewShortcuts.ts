import { useEffect, useRef } from 'react'
import type { SavedView } from '../rules/filters'
import { isTyping } from './CommandBar'

/**
 * ⌥1 to ⌥9 apply the saved views in order. The digit is read from the key's position (`code`), as ⌥ makes the
 * key type a symbol; a text field keeps its keys, and ⌥ with ⌘, Ctrl or Shift is left alone.
 */
export function useViewShortcuts(views: readonly SavedView[], onApply: (id: string) => void): void {
  const latest = useRef({ views, onApply })
  latest.current = { views, onApply }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || isTyping(e.target)) return
      const n = /^Digit([1-9])$/.exec(e.code)?.[1]
      const view = n ? latest.current.views[Number(n) - 1] : undefined
      if (!view) return
      e.preventDefault()
      latest.current.onApply(view.id)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}
