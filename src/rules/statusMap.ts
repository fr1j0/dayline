import type { Lane, ProjectValues, StatusMappings, WorkItem } from '../domain/types'

export function guessLane(option: string): Lane {
  const o = option.toLowerCase()
  if (/done|closed|shipped|complete/.test(o)) return 'done'
  if (/progress|review|doing|wip/.test(o)) return 'progress'
  return 'next'
}

export function laneFor(
  item: WorkItem,
  values: ProjectValues | null,
  mappings: StatusMappings,
): Lane | 'excluded' {
  if (item.closedReason === 'not_planned' || item.closedReason === 'duplicate') return 'excluded'
  if (item.state === 'merged') return 'done'
  if (item.state === 'closed') {
    // A PR closed without merging is not work that was done.
    return item.kind === 'pr' ? 'excluded' : 'done'
  }
  if (item.kind === 'pr') return 'progress'
  if (values?.status) {
    const { fieldName, option } = values.status
    return mappings[values.projectId]?.[fieldName]?.[option] ?? guessLane(option)
  }
  return item.pulls.some((p) => p.state === 'open') ? 'progress' : 'next'
}
