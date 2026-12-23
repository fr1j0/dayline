import { useSyncExternalStore } from 'react'
import type { ReadProgress } from '../data/reads'

// How far Flow's read is, kept outside the page: one opened midway shows it too.
let progress: ReadProgress | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

/** null: the read starts over, or there is none. */
export function setReadProgress(p: ReadProgress | null): void {
  progress = p
  for (const listener of listeners) listener()
}
export const useReadProgress = (): ReadProgress | null => useSyncExternalStore(subscribe, () => progress)
