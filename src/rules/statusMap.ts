import type { Lane, ProjectValues, StatusMappings, WorkItem } from '../domain/types'

const DONE = ['done', 'closed', 'shipped', 'complete', 'completed', 'fixed', 'resolved']
const PROGRESS = ['progress', 'review', 'reviewing', 'doing', 'wip']
const NEGATIONS = ['not', 'no', 'needs']

// "unreviewed", "unresolved", "incomplete": a negating prefix on a stem. "in" is
// limited to complete(d) so that "InProgress" is not read as a negation.
function isNegated(word: string): boolean {
  if (NEGATIONS.includes(word)) return true
  if (word.startsWith('un') && [...DONE, ...PROGRESS].includes(word.slice(2))) return true
  return word.startsWith('in') && ['complete', 'completed'].includes(word.slice(2))
}

export function guessLane(option: string): Lane {
  const words = option.toLowerCase().match(/[a-z]+/g) ?? []
  if (words.some(isNegated)) return 'next'
  if (words.some((w) => DONE.includes(w))) return 'done'
  if (words.some((w) => PROGRESS.includes(w))) return 'progress'
  return 'next'
}

const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

function savedLane(m: StatusMappings, projectId: string, field: string, option: string): Lane | undefined {
  if (!own(m, projectId)) return undefined
  const fields = m[projectId]
  if (!own(fields, field)) return undefined
  const options = fields[field]
  return own(options, option) ? options[option] : undefined
}

/**
 * The lane a project status value means on its own, by the saved mapping or else its name: the colour of its chip
 * wherever it shows, the same whatever lane the item sits in (an open PR, or a parent with work under way, can sit
 * in progress while its status still says Backlog). Null without a status.
 */
export function statusLane(values: ProjectValues | null, mappings: StatusMappings): Lane | null {
  if (!values?.status) return null
  const { fieldName, option } = values.status
  return savedLane(mappings, values.projectId, fieldName, option) ?? guessLane(option)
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
    return savedLane(mappings, values.projectId, fieldName, option) ?? guessLane(option)
  }
  return item.pulls.some((p) => p.state === 'open') ? 'progress' : 'next'
}
