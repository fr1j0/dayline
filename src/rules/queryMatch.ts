import type { Card, Iteration, ProjectMeta } from '../domain/types'
import type { Qualifier } from './query'
import { cardValues } from './signal'
import { addDays, localDate } from './time'

/** What a qualifier is matched against: the board's projects, who "@me" is, and the day "@today" is. */
export interface QueryContext { projects: ProjectMeta[]; viewer: string; today: Date }

/** A field name the way GitHub filters by it: lowercase, spaces as hyphens. */
export const slugField = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '-')

type Kind = 'text' | 'number' | 'date' | 'iteration'
type Role = 'status' | 'iteration' | 'target' | 'priority' | 'size' | 'estimate'

const ALIASES: Record<string, Role> = {
  status: 'status', iteration: 'iteration', target: 'target', 'target-date': 'target',
  priority: 'priority', size: 'size', estimate: 'estimate',
}
const ROLE_KIND: Record<Role, Kind> = { status: 'text', iteration: 'iteration', target: 'date', priority: 'text', size: 'text', estimate: 'number' }
const ITEM_KIND: Record<string, Kind> = {
  label: 'text', labels: 'text', repo: 'text', type: 'text', assignee: 'text', assignees: 'text',
  state: 'text', reason: 'text', updated: 'date', 'last-updated': 'text', is: 'text',
}
/** GitHub fields Dayline doesn't fetch, and how to say so. */
const UNREAD: Record<string, string> = {
  milestone: 'milestones', reviewers: 'reviewers', reviewer: 'reviewers', 'linked-pull-requests': 'linked pull requests',
  'parent-issue': 'parent issues', 'sub-issues-progress': 'sub-issue progress', author: 'authors', mentions: 'mentions',
}
const IS_VALUES = ['issue', 'pr', 'open', 'closed', 'merged', 'draft']
const STATE_VALUES = ['open', 'closed', 'merged']

/** The role a field name has on one project: a Dayline alias, or the project's own field name. */
function roleOn(name: string, meta: ProjectMeta | null): { role: Role; statusField?: string } | null {
  if (ALIASES[name]) return { role: ALIASES[name] }
  if (!meta) return null
  const status = meta.statusFields.find((f) => slugField(f.name) === name)
  if (status) return { role: 'status', statusField: status.name }
  if (meta.iteration && slugField(meta.iteration.fieldName) === name) return { role: 'iteration' }
  if (meta.targetDateFieldName && slugField(meta.targetDateFieldName) === name) return { role: 'target' }
  if (meta.priority && slugField(meta.priority.fieldName) === name) return { role: 'priority' }
  if (meta.size && slugField(meta.size.fieldName) === name) return { role: 'size' }
  if (meta.estimateFieldName && slugField(meta.estimateFieldName) === name) return { role: 'estimate' }
  return null
}

/** Whether the project has a field in that role. */
const hasRole = (role: Role, p: ProjectMeta) => ({
  status: p.statusFields.length > 0, iteration: p.iteration !== null, target: p.targetDateFieldName !== null,
  priority: p.priority !== null, size: p.size !== null, estimate: p.estimateFieldName !== null,
})[role]
const ROLE_NAME: Record<Role, string> = {
  status: 'a status', iteration: 'an iteration', target: 'a target date', priority: 'a priority', size: 'a size', estimate: 'an estimate',
}
/** A role's kind on a project: a size in points is a number, a T-shirt size text. */
const roleKind = (role: Role, meta: ProjectMeta | null): Kind =>
  role === 'size' && meta?.size?.kind === 'points' ? 'number' : ROLE_KIND[role]

/** The field's kind wherever any project on the board knows it; null when none does. */
function kindOf(name: string, ctx: QueryContext): Kind | null {
  if (ITEM_KIND[name]) return ITEM_KIND[name]
  for (const meta of ctx.projects) {
    const r = roleOn(name, meta)
    if (r && hasRole(r.role, meta)) return roleKind(r.role, meta)
  }
  return null
}

/** '@today', '@today-7d', '@today+2w' or YYYY-MM-DD, as YYYY-MM-DD; null when it is none of these. */
function dateOf(value: string, today: Date): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const rel = /^@today(?:([+-])(\d+)([dw]))?$/i.exec(value)
  if (!rel) return null
  const n = rel[1] ? Number(rel[2]) * (rel[3].toLowerCase() === 'w' ? 7 : 1) * (rel[1] === '-' ? -1 : 1) : 0
  return addDays(localDate(today), n)
}

/** Why no project on the board can evaluate the qualifier, in words; null when it applies. */
export function qualifierProblem(q: Qualifier, ctx: QueryContext): string | null {
  if (q.error) return q.error
  if (q.kind === 'title') return null
  if (UNREAD[q.field]) return `Dayline doesn't read ${UNREAD[q.field]}`
  // A project's other status fields ("Delivery Status") come without options or values: only the one a card's lane
  // comes from is read. Matching them would quietly find nothing.
  const statusFields = ctx.projects.flatMap((p) => p.statusFields).filter((f) => slugField(f.name) === q.field)
  if (statusFields.length > 0 && statusFields.every((f) => f.options.length === 0)) return `Dayline doesn't read the “${statusFields[0].name}” field`
  const kind = kindOf(q.field, ctx)
  // Dayline's own name for a field none of the projects has: say which kind of field is missing.
  if (!kind && ALIASES[q.field]) return `None of these projects has ${ROLE_NAME[ALIASES[q.field]]} field`
  if (!kind) return `No field called “${q.field}” on these projects`
  if (q.kind !== 'field') return null
  if (q.op !== '=' && kind === 'text') return `“${q.field}:” can't be compared`
  if (q.field === 'is') {
    const bad = q.values.find((v) => !IS_VALUES.includes(v.toLowerCase()))
    return bad === undefined ? null : '“is:” takes issue, pr, open, closed, merged or draft'
  }
  if (q.field === 'state' && q.values.some((v) => !STATE_VALUES.includes(v.toLowerCase()))) return '“state:” takes open, closed or merged'
  if (q.field === 'last-updated' && !/^\d+days?$/i.test(q.values[0])) return '“last-updated:” takes a number of days, such as 7days'
  for (const v of q.values) {
    if (q.op === 'range' && v === '*') continue
    if (kind === 'date' && dateOf(v, ctx.today) === null) return `“${v}” isn't a date: use YYYY-MM-DD or @today`
    if (kind === 'number' && !Number.isFinite(Number(v))) return `“${v}” isn't a number`
  }
  return null
}

/** The project's iterations in start order, and the one today falls in. */
function iterationsAround(meta: ProjectMeta, today: Date): { list: Iteration[]; current: number } {
  const list = [...(meta.iteration?.iterations ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate))
  const day = localDate(today)
  return { list, current: list.findIndex((it) => it.startDate <= day && day < addDays(it.startDate, it.durationDays)) }
}

/** The card's values for a field, as strings (dates YYYY-MM-DD; iterations their ids), and the field's kind. */
function valuesOf(card: Card, name: string, ctx: QueryContext): { kind: Kind; list: string[] } {
  const { item } = card
  switch (name) {
    case 'label': case 'labels': return { kind: 'text', list: item.labels }
    case 'repo': return { kind: 'text', list: [item.repo] }
    case 'type': return { kind: 'text', list: item.issueType ? [item.issueType] : [] }
    // A review card's people are the author who asked; Dayline doesn't fetch the pull request's assignees.
    case 'assignee': case 'assignees': return { kind: 'text', list: card.row === 'reviews' ? [] : item.people.map((p) => p.login) }
    case 'state': return { kind: 'text', list: [item.state] }
    case 'reason': return { kind: 'text', list: item.closedReason ? [item.closedReason.replace('_', ' ')] : [] }
    case 'updated': return { kind: 'date', list: [localDate(new Date(item.updatedAt))] }
  }
  const meta = ctx.projects.find((p) => p.id === card.project?.id) ?? null
  const role = roleOn(name, meta)
  const v = cardValues(card)
  if (!role || !v) return { kind: role ? roleKind(role.role, meta) : 'text', list: [] }
  const some = (x: string | number | null | undefined) => (x === null || x === undefined || x === '' ? [] : [String(x)])
  switch (role.role) {
    case 'status': {
      if (!v.status || (role.statusField && v.status.fieldName !== role.statusField)) return { kind: 'text', list: [] }
      return { kind: 'text', list: [v.status.option] }
    }
    case 'iteration': return { kind: 'iteration', list: some(v.iterationId) }
    case 'target': return { kind: 'date', list: some(v.targetDate) }
    case 'priority': return { kind: 'text', list: some(v.priority) }
    case 'size': return { kind: roleKind('size', meta), list: some(v.size) }
    case 'estimate': return { kind: 'number', list: some(v.estimate) }
  }
}

function compare(a: string, b: string, kind: Kind): number {
  if (kind === 'number') return Number(a) - Number(b)
  return a < b ? -1 : a > b ? 1 : 0
}

/** One value of the card against one value of the qualifier. */
function valueMatches(have: string, want: string, q: Qualifier, kind: Kind, card: Card, ctx: QueryContext): boolean {
  if (kind === 'iteration') {
    const meta = ctx.projects.find((p) => p.id === card.project?.id)
    if (!meta) return false
    // Iterations compare by their place in start order; '@current', '@next', '@previous' or a title name one.
    const { list, current } = iterationsAround(meta, ctx.today)
    const place = (w: string): number | null => {
      const at = { '@current': 0, '@next': 1, '@previous': -1 }[w.toLowerCase()]
      if (at !== undefined) return current >= 0 && list[current + at] ? current + at : null
      const i = list.findIndex((it) => it.title.toLowerCase() === w.toLowerCase())
      return i < 0 ? null : i
    }
    const mine = list.findIndex((it) => it.id === have)
    if (mine < 0) return false
    if (q.op === 'range') {
      const [from, to] = q.values.map((w) => (w === '*' ? '*' : place(w)))
      if (from === null || to === null) return false
      return (from === '*' || mine >= from) && (to === '*' || mine <= to)
    }
    const w = place(want)
    if (w === null) return false
    switch (q.op) {
      case '>': return mine > w
      case '>=': return mine >= w
      case '<': return mine < w
      case '<=': return mine <= w
      default: return mine === w
    }
  }
  const norm = (x: string) => (kind === 'date' ? dateOf(x, ctx.today) ?? x : x)
  if (q.op === 'range') {
    const [from, to] = q.values
    return (from === '*' || compare(have, norm(from), kind) >= 0) && (to === '*' || compare(have, norm(to), kind) <= 0)
  }
  const w = want === '@me' ? ctx.viewer : norm(want)
  const c = kind === 'text' ? (have.toLowerCase() === w.toLowerCase() ? 0 : 1) : compare(have, w, kind)
  switch (q.op) {
    case '>': return kind !== 'text' && c > 0
    case '>=': return kind !== 'text' && c >= 0
    case '<': return kind !== 'text' && c < 0
    case '<=': return kind !== 'text' && c <= 0
    default: return c === 0
  }
}

function isMatch(card: Card, value: string): boolean {
  const { item } = card
  switch (value.toLowerCase()) {
    case 'issue': return item.kind === 'issue'
    case 'pr': return item.kind === 'pr'
    case 'draft': return item.kind === 'pr' && item.pulls.some((p) => p.isDraft)
    default: return item.state === value.toLowerCase()
  }
}

/** True when the card matches. Only for a qualifier with no problem; a field this card's project lacks is empty. */
export function matchQualifier(card: Card, q: Qualifier, ctx: QueryContext): boolean {
  if (q.kind === 'title') {
    const hit = card.item.title.toLowerCase().includes(q.values[0].toLowerCase())
    return q.negated ? !hit : hit
  }
  if (q.kind === 'has' || q.kind === 'no') {
    const any = valuesOf(card, q.field, ctx).list.length > 0
    const hit = q.kind === 'has' ? any : !any
    return q.negated ? !hit : hit
  }
  let hit: boolean
  if (q.field === 'is') hit = q.values.some((v) => isMatch(card, v))
  else if (q.field === 'last-updated') {
    const days = parseInt(q.values[0], 10)
    hit = localDate(new Date(card.item.updatedAt)) >= addDays(localDate(ctx.today), -days)
  } else {
    const { kind, list } = valuesOf(card, q.field, ctx)
    const wants = q.op === 'range' ? [''] : q.values
    hit = list.some((have) => wants.some((want) => valueMatches(have, want, q, kind, card, ctx)))
  }
  return q.negated ? !hit : hit
}
