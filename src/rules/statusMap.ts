import type { Lane, ProjectValues, StatusMappings, WorkItem } from '../domain/types'

const DONE = ['done', 'closed', 'shipped', 'complete', 'completed', 'fixed', 'resolved']
/** Dropped: nothing is left to do, so it is out of the way with what is done. */
const DROPPED = ['cancelled', 'canceled', 'abandoned', 'duplicate']
const WONT = /\bwon ?t (?:do|fix)\b/
/** Done, unless the name says where it went short of users ("Deployed to staging"). */
const DELIVERED = ['merged', 'released', 'deployed', 'verified']
const SHORT_OF_USERS = ['dev', 'development', 'staging', 'test', 'testing', 'qa', 'uat']
const PROGRESS = [
  'progress', 'review', 'reviewing', 'doing', 'wip', 'started', 'active', 'developing', 'implementing', 'coding', 'testing', 'qa',
]
/** Under way only as "In development" or "Under test": "Ready for development" still waits for someone to begin. */
const UNDER_WAY = /\b(?:in|under) (?:dev|development|implementation|test)\b/
/** Work that waits: Next, as any name Dayline does not know is, but these it knows. */
const WAITING = [
  'backlog', 'todo', 'do', 'new', 'open', 'ready', 'next', 'planned', 'planning', 'triage', 'queued', 'queue', 'upcoming', 'later', 'inbox',
  'icebox', 'idea', 'ideas', 'pending', 'waiting', 'blocked', 'hold', 'paused', 'stuck', 'unreviewed',
]
/** "To be done" is not done, and an "Active backlog" is a backlog. */
const NEGATIONS = ['not', 'no', 'needs', 'be', 'backlog']

// "unreviewed", "unresolved", "incomplete": a negating prefix on a stem. "in" is
// limited to complete(d) so that "InProgress" is not read as a negation.
function isNegated(word: string): boolean {
  if (NEGATIONS.includes(word)) return true
  if (word.startsWith('un') && [...DONE, ...DELIVERED, ...PROGRESS].includes(word.slice(2))) return true
  return word.startsWith('in') && ['complete', 'completed'].includes(word.slice(2))
}

/** The lane a status name says, or null when Dayline knows none of its words. */
function readLane(option: string): Lane | null {
  const words = option.toLowerCase().match(/[a-z]+/g) ?? []
  const has = (list: string[]) => words.some((w) => list.includes(w))
  if (words.some(isNegated)) return 'next'
  if (has(DONE) || has(DROPPED) || WONT.test(words.join(' '))) return 'done'
  if (has(DELIVERED)) return has(SHORT_OF_USERS) ? 'progress' : 'done'
  if (has(PROGRESS) || UNDER_WAY.test(words.join(' '))) return 'progress'
  return has(WAITING) ? 'next' : null
}

/** The lane for a status nobody chose one for: what its name says, else Next. */
export function guessLane(option: string): Lane {
  return readLane(option) ?? 'next'
}

const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k)

function savedLane(m: StatusMappings, projectId: string, field: string, option: string): Lane | undefined {
  if (!own(m, projectId)) return undefined
  const fields = m[projectId]
  if (!own(fields, field)) return undefined
  const options = fields[field]
  return own(options, option) ? options[option] : undefined
}

/** Whether a status is in Next only because Dayline does not know its name, and no lane was chosen for it. */
export function laneUnsure(m: StatusMappings, projectId: string, field: string, option: string): boolean {
  return savedLane(m, projectId, field, option) === undefined && readLane(option) === null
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

/** Whether an open issue was reopened after its status was set to Done: the status is left over, and there is work again. */
export function reopenedSinceDone(item: WorkItem, values: ProjectValues | null, mappings: StatusMappings): boolean {
  const setAt = values?.status?.setAt
  return item.kind === 'issue' && item.state === 'open' && !!item.reopenedAt && !!setAt
    && Date.parse(item.reopenedAt) > Date.parse(setAt) && statusLane(values, mappings) === 'done'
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
  const byStatus = reopenedSinceDone(item, values, mappings) ? null : statusLane(values, mappings)
  if (byStatus) return byStatus
  return item.pulls.some((p) => p.state === 'open') ? 'progress' : 'next'
}
