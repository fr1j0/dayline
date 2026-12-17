import type { ProjectValues, WorkItem } from '../domain/types'

/**
 * Picks the project entry that represents an item: the filtered project when a
 * filter is set (null if the item is not in it), otherwise the most recently
 * updated entry. `alsoIn` counts the entries not chosen.
 */
export function chooseValues(
  item: WorkItem,
  filterProjectId: string | null,
): { values: ProjectValues | null; alsoIn: number } {
  const entries = item.projectValues
  if (entries.length === 0) return { values: null, alsoIn: 0 }
  if (filterProjectId !== null) {
    const values = entries.find((e) => e.projectId === filterProjectId) ?? null
    return { values, alsoIn: entries.length - (values ? 1 : 0) }
  }
  const values = entries.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a))
  return { values, alsoIn: entries.length - 1 }
}
