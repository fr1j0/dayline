import { useSyncExternalStore } from 'react'
import type { ReadProgress } from '../data/reads'

/** The name of the viewer's own read; a team's goes by its repository. */
export const YOURS = 'yours'

// How far each of Flow's reads is, kept outside the page: one opened midway shows it too.
const progress = new Map<string, ReadProgress>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const changed = () => { for (const listener of listeners) listener() }

/** null: the read starts over. */
export function setReadProgress(read: string, p: ReadProgress | null): void {
  if (p) progress.set(read, p)
  else progress.delete(read)
  changed()
}
export function clearReadProgress(): void {
  progress.clear()
  changed()
}
export const useReadProgress = (read: string): ReadProgress | null => useSyncExternalStore(subscribe, () => progress.get(read) ?? null)
