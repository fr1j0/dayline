import type {
  ChecksState, Iteration, MineReason, Person, ProjectMeta, ProjectValues, PullSignal, ReviewItem, StatusField, WorkItem,
} from '../domain/types'
import { isBug } from '../rules/bugs'
import { settled, type PullNotes } from './pullNotes'

// The response shapes of the queries in queries.ts, as far as they are read here.
interface Named { name: string }
interface RawPerson { login: string; avatarUrl?: string }
interface Nodes<T> { nodes: (T | null)[] }
interface RawCommit { commit: { committedDate: string; statusCheckRollup: { state: string } | null } }
interface RawPull {
  number: number; title?: string; url: string; state: string; isDraft: boolean; reviewDecision: string | null
  author?: { login: string } | null
  commits: Nodes<RawCommit>
  notes?: PullNotes
}
interface RawFieldValue {
  __typename: string; field?: Named
  name?: string; updatedAt?: string; iterationId?: string; number?: number | null; date?: string | null
}
interface RawProjectItem { updatedAt: string; project: { id: string }; fieldValues: Nodes<RawFieldValue> }
interface RawIssue {
  __typename?: 'Issue'
  id: string; number: number; title: string; url: string; state: string; stateReason: string | null
  closedAt: string | null; updatedAt: string; repository: { nameWithOwner: string }
  issueType: Named | null; labels: Nodes<Named>; assignees?: Nodes<RawPerson>; projectItems: Nodes<RawProjectItem>
  closedByPullRequestsReferences: Nodes<RawPull>
  timelineItems?: Nodes<{ createdAt: string }>
  subIssues?: Nodes<RawIssue>; subIssuesSummary?: { total: number }; parent?: RawIssue | null
}
interface RawPullRequest {
  __typename: 'PullRequest'
  id: string; number: number; title: string; url: string; state: string; closedAt: string | null; updatedAt: string
  isDraft: boolean; reviewDecision: string | null; repository: { nameWithOwner: string }
  author: RawPerson | null; assignees?: Nodes<RawPerson>; labels: Nodes<Named>; projectItems: Nodes<RawProjectItem>
  commits: Nodes<RawCommit>
  notes?: PullNotes
  reviews: Nodes<{ submittedAt: string | null; author: { login: string } | null }>
}
interface RawSearch { search: { nodes: (RawIssue | RawPullRequest | { __typename: string } | null)[] } }

const present = <T>(list: Nodes<T> | null | undefined): T[] =>
  (list?.nodes ?? []).filter((n): n is T => n !== null)

/** People with an https avatar URL; GitHub always sends one, so anyone else is left out. */
const people = (list: RawPerson[]): Person[] =>
  list.filter((p) => p.avatarUrl?.startsWith('https://')).map((p) => ({ login: p.login, avatarUrl: p.avatarUrl! }))

// Field-name rules, shared with normalizeProject so values and meta agree.
const lower = (s: string) => s.trim().toLowerCase()
export const isStatusField = (name: string) => lower(name) === 'status' || lower(name).endsWith(' status')
const POINTS = ['points', 'story points']
const TARGET_DATES = ['target date', 'end date', 'due date']

export function checks(state: string | undefined | null): ChecksState {
  switch (state) {
    case 'FAILURE': case 'ERROR': return 'fail'
    case 'PENDING': case 'EXPECTED': return 'pending'
    case 'SUCCESS': return 'pass'
    default: return 'none'
  }
}

export function decision(d: string | null): PullSignal['reviewDecision'] {
  switch (d) {
    case 'APPROVED': return 'approved'
    case 'CHANGES_REQUESTED': return 'changes_requested'
    case 'REVIEW_REQUIRED': return 'review_required'
    default: return null
  }
}

const pullState = (s: string): PullSignal['state'] => (s === 'MERGED' ? 'merged' : s === 'CLOSED' ? 'closed' : 'open')

function lastCommit(commits: Nodes<RawCommit>): RawCommit['commit'] | null {
  const list = present(commits)
  return list.length > 0 ? list[list.length - 1].commit : null
}

function pullSignal(p: RawPull | RawPullRequest): PullSignal {
  const stand = settled(checks(lastCommit(p.commits)?.statusCheckRollup?.state), p.notes?.commits && present(p.notes.commits)[0]?.commit.statusCheckRollup?.contexts)
  const comments = present(p.notes?.reviewThreads).filter((t) => !t.isResolved).length
  return {
    number: p.number, url: p.url, state: pullState(p.state), isDraft: p.isDraft,
    checks: stand.checks, reviewDecision: decision(p.reviewDecision),
    title: p.title, author: p.author?.login,
    ...(stand.blocking.length > 0 && { blocking: stand.blocking }), ...(stand.optional.length > 0 && { optional: stand.optional }),
    ...(p.notes?.reviewThreads && { comments }),
  }
}

function projectValues(raw: RawProjectItem, bug: boolean): ProjectValues {
  const values: ProjectValues = {
    projectId: raw.project.id, updatedAt: raw.updatedAt, status: null,
    iterationId: null, size: null, estimate: null, targetDate: null, priority: null,
  }
  const statuses: NonNullable<ProjectValues['status']>[] = []
  let dateRank = Infinity
  for (const v of present(raw.fieldValues)) {
    const field = v.field?.name
    if (!field) continue
    const name = lower(field)
    switch (v.__typename) {
      case 'ProjectV2ItemFieldSingleSelectValue':
        if (v.name == null) break
        if (isStatusField(field)) statuses.push({ fieldName: field, option: v.name, setAt: v.updatedAt })
        else if (name === 'priority') values.priority = v.name
        else if (name === 'size' && values.size === null) values.size = v.name
        break
      case 'ProjectV2ItemFieldIterationValue':
        values.iterationId ??= v.iterationId ?? null
        break
      case 'ProjectV2ItemFieldNumberValue':
        if (v.number == null) break
        if (POINTS.includes(name)) values.size = v.number
        else if (name === 'estimate') values.estimate = v.number
        break
      case 'ProjectV2ItemFieldDateValue': {
        const rank = TARGET_DATES.indexOf(name)
        if (v.date && rank >= 0 && rank < dateRank) {
          dateRank = rank
          values.targetDate = v.date
        }
        break
      }
    }
  }
  // A bug follows a bug-specific status field ("Bug Status") when it has one set.
  const own = bug ? statuses.find((s) => lower(s.fieldName) !== 'status') : undefined
  values.status = own ?? statuses.find((s) => lower(s.fieldName) === 'status') ?? statuses[0] ?? null
  return values
}

export function closedReason(state: string, reason: string | null): WorkItem['closedReason'] {
  if (state !== 'CLOSED') return null
  if (reason === 'NOT_PLANNED') return 'not_planned'
  if (reason === 'DUPLICATE') return 'duplicate'
  return 'completed'
}

function issueItem(raw: RawIssue, reasons: MineReason[], parentId: string | null, withSubs: boolean): WorkItem {
  const base: WorkItem = {
    id: raw.id, kind: 'issue', number: raw.number, repo: raw.repository.nameWithOwner, title: raw.title, url: raw.url,
    state: raw.state === 'CLOSED' ? 'closed' : 'open', closedReason: closedReason(raw.state, raw.stateReason),
    closedAt: raw.closedAt, updatedAt: raw.updatedAt,
    reopenedAt: raw.state === 'CLOSED' ? undefined : present(raw.timelineItems)[0]?.createdAt,
    issueType: raw.issueType?.name ?? null, labels: present(raw.labels).map((l) => l.name),
    reasons, projectValues: [], parentId, subIssues: [], subIssuesTotal: 0,
    pulls: present(raw.closedByPullRequestsReferences).map(pullSignal), people: people(present(raw.assignees)),
  }
  const bug = isBug(base)
  base.projectValues = present(raw.projectItems).map((p) => projectValues(p, bug))
  if (withSubs) {
    base.subIssues = present(raw.subIssues).map((s) => issueItem(s, [], raw.id, false))
    base.subIssuesTotal = Math.max(raw.subIssuesSummary?.total ?? 0, base.subIssues.length)
  }
  return base
}

function prItem(raw: RawPullRequest, reasons: MineReason[]): WorkItem {
  const own = pullSignal(raw)
  const base: WorkItem = {
    id: raw.id, kind: 'pr', number: raw.number, repo: raw.repository.nameWithOwner, title: raw.title, url: raw.url,
    state: own.state, closedReason: null, closedAt: raw.closedAt, updatedAt: raw.updatedAt,
    issueType: null, labels: present(raw.labels).map((l) => l.name),
    reasons, projectValues: [], parentId: null, subIssues: [], subIssuesTotal: 0, pulls: [own],
    people: people(present(raw.assignees)),
  }
  const bug = isBug(base)
  base.projectValues = present(raw.projectItems).map((p) => projectValues(p, bug))
  return base
}

function searchNodes(raw: unknown): RawSearch['search']['nodes'] {
  return (raw as RawSearch | null)?.search?.nodes ?? []
}

/**
 * Search results as work items. A result's parent that is not itself a result
 * is added with no reasons, so the board can show it as a partly-owned parent.
 */
/** `reason` is why the items are mine; null for a project's items fetched for the whole board, which carry none. */
export function normalizeIssues(raw: unknown, reason: MineReason | null): WorkItem[] {
  const reasons = (): MineReason[] => (reason ? [reason] : [])
  const out: WorkItem[] = []
  const parents: WorkItem[] = []
  for (const node of searchNodes(raw)) {
    if (!node) continue
    if (node.__typename === 'PullRequest') out.push(prItem(node as RawPullRequest, reasons()))
    else if (node.__typename === 'Issue') {
      const issue = node as RawIssue
      out.push(issueItem(issue, reasons(), issue.parent?.id ?? null, true))
      if (issue.parent) parents.push(issueItem(issue.parent, [], null, true))
    }
  }
  const ids = new Set(out.map((i) => i.id))
  for (const p of parents) {
    if (ids.has(p.id)) continue
    ids.add(p.id)
    out.push(p)
  }
  return out
}

/**
 * Review-row items. `raw` holds the review-requested and reviewed-by searches.
 * Requested wins; otherwise a pull pushed to after my latest review is a
 * re-review, and anything else I reviewed is submitted. The board keeps
 * submitted reviews inside the done window.
 */
export function normalizeReviews(raw: unknown, viewer: string): ReviewItem[] {
  const { requested, reviewed } = (raw ?? {}) as { requested?: unknown; reviewed?: unknown }
  const out = new Map<string, ReviewItem>()
  const pulls = (r: unknown) =>
    searchNodes(r)
      .filter((n): n is RawPullRequest => n?.__typename === 'PullRequest')
      .filter((pr) => pr.author?.login !== viewer)

  // A review card shows who asked for it: the pull request's author.
  const reviewPr = (pr: RawPullRequest): WorkItem => ({ ...prItem(pr, ['review']), people: people(pr.author ? [pr.author] : []) })

  // My submitted reviews' times, oldest first; a browsed past day's Done reads them all.
  const myReviews = (pr: RawPullRequest): string[] =>
    present(pr.reviews)
      .filter((r) => r.author?.login === viewer && r.submittedAt)
      .map((r) => r.submittedAt!)
      .sort((a, b) => Date.parse(a) - Date.parse(b))
  const latestReview = (pr: RawPullRequest): string | null => {
    const times = myReviews(pr)
    return times.length > 0 ? times[times.length - 1] : null
  }

  // The requested search asks for my latest review only; the reviewed-by search has the full list.
  const reviewedById = new Map(pulls(reviewed).map((pr) => [pr.id, pr]))
  for (const pr of pulls(requested)) {
    out.set(pr.id, {
      pr: reviewPr(pr), reviewState: 'requested',
      requestedBy: pr.author?.login ?? null, submittedAt: latestReview(pr),
      submittedDates: myReviews(reviewedById.get(pr.id) ?? pr),
    })
  }
  for (const pr of pulls(reviewed)) {
    if (out.has(pr.id)) continue
    const submittedAt = latestReview(pr)
    if (!submittedAt) continue
    const committed = lastCommit(pr.commits)?.committedDate ?? null
    const rereview = pr.state === 'OPEN' && committed !== null && Date.parse(committed) > Date.parse(submittedAt)
    out.set(pr.id, {
      pr: reviewPr(pr), reviewState: rereview ? 'rereview' : 'submitted',
      requestedBy: pr.author?.login ?? null, submittedAt, submittedDates: myReviews(pr),
    })
  }
  return [...out.values()]
}

interface RawIteration { id: string; title: string; startDate: string; duration: number }
interface RawField {
  __typename: string; id: string; name: string; dataType: string
  options?: Named[]
  configuration?: { iterations: RawIteration[]; completedIterations: RawIteration[] }
}
interface RawProject {
  node: { id: string; number: number; title: string; url: string; owner: { login?: string } | null; fields: Nodes<RawField> }
}

/** Stable 0..5 colour slot from the project id (FNV-1a). */
function colorIndex(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193)
  return (h >>> 0) % 6
}

export function normalizeProject(raw: unknown): ProjectMeta {
  const node = (raw as RawProject).node
  const fields = present(node.fields)
  const named = (type: string, names: string[]) =>
    names.map((n) => fields.find((f) => f.dataType === type && lower(f.name) === n)).find(Boolean)

  const statusFields: StatusField[] = fields
    .filter((f) => f.dataType === 'SINGLE_SELECT' && isStatusField(f.name))
    .map((f) => ({ id: f.id, name: f.name, options: (f.options ?? []).map((o) => o.name) }))

  const iterField = fields.find((f) => f.dataType === 'ITERATION')
  const toIteration = (i: RawIteration): Iteration =>
    ({ id: i.id, title: i.title, startDate: i.startDate, durationDays: i.duration })
  const iterations = iterField?.configuration
    ? [...iterField.configuration.completedIterations, ...iterField.configuration.iterations]
      .map(toIteration).sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0))
    : []

  const points = named('NUMBER', POINTS)
  const tshirt = named('SINGLE_SELECT', ['size'])
  const priority = named('SINGLE_SELECT', ['priority'])

  return {
    id: node.id, number: node.number, title: node.title, owner: node.owner?.login ?? '', url: node.url,
    colorIndex: colorIndex(node.id),
    statusFields,
    iteration: iterField ? { fieldName: iterField.name, iterations } : null,
    size: points ? { fieldName: points.name, kind: 'points' } : tshirt ? { fieldName: tshirt.name, kind: 'tshirt' } : null,
    estimateFieldName: named('NUMBER', ['estimate'])?.name ?? null,
    targetDateFieldName: named('DATE', TARGET_DATES)?.name ?? null,
    priority: priority ? { fieldName: priority.name, options: (priority.options ?? []).map((o) => o.name) } : null,
  }
}
