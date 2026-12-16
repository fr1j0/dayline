import type { WorkItem } from '../domain/types'

/** An issue type wins; the "bug" label only counts when no type is set. */
export function isBug(item: WorkItem): boolean {
  if (item.issueType !== null) return item.issueType === 'Bug'
  return item.labels.some((l) => l.toLowerCase() === 'bug')
}
