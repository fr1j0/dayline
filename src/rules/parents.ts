import type { Lane, ParentSummary, StatusMappings, WorkItem } from '../domain/types'
import { isBug } from './bugs'
import { chooseValues } from './projectChoice'
import { failingOpenPull } from './signal'
import { laneFor } from './statusMap'

const ORDER: Record<Lane, number> = { progress: 0, next: 1, done: 2 }

export function summarizeParent(
  parent: WorkItem,
  mineIds: Set<string>,
  mappings: StatusMappings,
  filterProjectId: string | null = null,
): ParentSummary {
  const children: ParentSummary['children'] = []
  const counts: Record<Lane, number> = { done: 0, progress: 0, next: 0 }
  let bugCount = 0
  for (const item of parent.subIssues) {
    const lane = laneFor(item, chooseValues(item, filterProjectId).values, mappings)
    if (lane === 'excluded') continue
    counts[lane] += 1
    if (isBug(item) && lane !== 'done') bugCount += 1
    children.push({
      item, lane, mine: mineIds.has(item.id),
      checksFailing: failingOpenPull(item) !== null,
    })
  }
  // Array.prototype.sort is stable, so source order holds within each group.
  children.sort((a, b) => ORDER[a.lane] - ORDER[b.lane] || Number(b.mine) - Number(a.mine))
  const unfetched = Math.max(0, parent.subIssuesTotal - parent.subIssues.length)
  return { ...counts, total: children.length, bugCount, unfetched, children }
}

export function placeParent(s: ParentSummary): Lane {
  // Sub-issues that were not fetched may be open, so the parent is not done.
  if (s.total > 0 && s.done === s.total && s.unfetched === 0) return 'done'
  if (s.progress > 0 || s.done > 0) return 'progress'
  return 'next'
}
