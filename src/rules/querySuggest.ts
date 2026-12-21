import type { Card, ProjectMeta } from '../domain/types'
import { fuzzyMatch } from './fuzzy'
import { slugField, type QueryContext } from './queryMatch'
import { cardValues } from './signal'
import { addDays, localDate } from './time'

/** At most this many suggestions in the group. */
export const QUERY_PER_GROUP = 6

export interface QuerySuggestion {
  /** The text the input takes, or the chip, when chosen. */
  insert: string
  label: string
  /** Matched characters of `label`. */
  hits: number[]
  hint?: string
  icon: 'filter' | 'iterations' | 'calendar' | 'tag' | 'person'
  /** The value typed in full: it ranks first. */
  exact?: boolean
  /** How well it matched: 0 at a word start, 1 inside a word, 2 scattered letters. */
  score: number
}
export interface QuerySuggestions { group: string; list: QuerySuggestion[] }

type Role = 'status' | 'iteration' | 'target' | 'priority' | 'size' | 'estimate'
interface Field { name: string; display: string; role?: Role; meta?: ProjectMeta; statusField?: string; emptyable: boolean }

const NONE: QuerySuggestions = { group: '', list: [] }

/** Every field name the board knows: Dayline's own, then each project's, once each. */
function fieldsOf(ctx: QueryContext): Field[] {
  const out: Field[] = []
  const add = (f: Field) => { if (!out.some((o) => o.name === f.name)) out.push(f) }
  const withMeta = (role: Role) => ctx.projects.find((p) => (role === 'iteration' ? p.iteration : role === 'priority' ? p.priority : true))
  add({ name: 'status', display: 'Status', role: 'status', emptyable: true })
  add({ name: 'iteration', display: 'Iteration', role: 'iteration', meta: withMeta('iteration'), emptyable: true })
  add({ name: 'label', display: 'Label', emptyable: true })
  add({ name: 'assignee', display: 'Assignee', emptyable: true })
  add({ name: 'priority', display: 'Priority', role: 'priority', meta: withMeta('priority'), emptyable: true })
  add({ name: 'size', display: 'Size', role: 'size', emptyable: true })
  add({ name: 'estimate', display: 'Estimate', role: 'estimate', emptyable: true })
  add({ name: 'target', display: 'Target', role: 'target', emptyable: true })
  add({ name: 'repo', display: 'Repo', emptyable: false })
  add({ name: 'type', display: 'Type', emptyable: true })
  add({ name: 'is', display: 'Is', emptyable: false })
  add({ name: 'state', display: 'State', emptyable: false })
  add({ name: 'reason', display: 'Reason', emptyable: true })
  add({ name: 'updated', display: 'Updated', emptyable: false })
  add({ name: 'last-updated', display: 'Last updated', emptyable: false })
  for (const p of ctx.projects) {
    // Status fields Dayline holds no options or values for are left out: they could only filter wrongly.
    for (const f of p.statusFields.filter((sf) => sf.options.length > 0)) add({ name: slugField(f.name), display: f.name, role: 'status', statusField: f.name, meta: p, emptyable: true })
    if (p.iteration) add({ name: slugField(p.iteration.fieldName), display: p.iteration.fieldName, role: 'iteration', meta: p, emptyable: true })
    if (p.targetDateFieldName) add({ name: slugField(p.targetDateFieldName), display: p.targetDateFieldName, role: 'target', meta: p, emptyable: true })
    if (p.priority) add({ name: slugField(p.priority.fieldName), display: p.priority.fieldName, role: 'priority', meta: p, emptyable: true })
    if (p.size) add({ name: slugField(p.size.fieldName), display: p.size.fieldName, role: 'size', meta: p, emptyable: true })
    if (p.estimateFieldName) add({ name: slugField(p.estimateFieldName), display: p.estimateFieldName, role: 'estimate', meta: p, emptyable: true })
  }
  // Dayline's own names only where a project has the field: iteration: on boards without sprints would be flagged.
  const has = (role: Role, p: ProjectMeta) => ({
    status: p.statusFields.some((f) => f.options.length > 0), iteration: p.iteration !== null, target: p.targetDateFieldName !== null,
    priority: p.priority !== null, size: p.size !== null, estimate: p.estimateFieldName !== null,
  })[role]
  return out.filter((f) => !f.role || ctx.projects.some((p) => has(f.role!, p)))
}

const uniq = (xs: string[]) => xs.filter((x, i) => x !== '' && xs.indexOf(x) === i)
const dayText = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/** The iterations of a project in start order, and the index of today's. */
function iterations(meta: ProjectMeta | undefined, today: Date) {
  const list = [...(meta?.iteration?.iterations ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate))
  const day = localDate(today)
  return { list, current: list.findIndex((it) => it.startDate <= day && day < addDays(it.startDate, it.durationDays)) }
}

/** A field's values to offer, as [value, hint?], in the order they are offered. */
function valuesFor(f: Field, cards: Card[], ctx: QueryContext): [string, string?][] {
  const plain = (xs: string[]): [string][] => uniq(xs).map((x) => [x])
  const project = (pick: (c: Card) => string | number | null | undefined) =>
    plain(cards.map((c) => { const v = pick(c); return v === null || v === undefined ? '' : String(v) }))
  switch (f.name) {
    case 'label': return plain(cards.flatMap((c) => c.item.labels))
    // Me once, as @me.
    case 'assignee': return [['@me', ctx.viewer], ...plain(cards.filter((c) => c.row !== 'reviews').flatMap((c) => c.item.people.map((p) => p.login)).filter((l) => l.toLowerCase() !== ctx.viewer.toLowerCase()))]
    case 'repo': return plain(cards.map((c) => c.item.repo))
    case 'type': return plain(cards.map((c) => c.item.issueType ?? ''))
    case 'is': return plain(['issue', 'pr', 'open', 'closed', 'merged', 'draft'])
    case 'state': return plain(['open', 'closed', 'merged'])
    case 'reason': return plain(['completed', 'not planned', 'duplicate'])
    case 'updated': return [['@today', 'Today'], ['>=@today-7d', 'In the last week'], ['<@today-30d', 'Over a month ago']]
    case 'last-updated': return [['7days'], ['14days'], ['30days']]
  }
  switch (f.role) {
    case 'iteration': {
      const { list, current } = iterations(f.meta, ctx.today)
      const out: [string, string?][] = []
      const at = (i: number) => list[current + i]
      if (current >= 0) {
        const cur = list[current]
        out.push(['@current', `${cur.title} · ends ${dayText(addDays(cur.startDate, cur.durationDays - 1))}`])
        if (at(1)) out.push(['@next', at(1).title])
        if (at(-1)) out.push(['@previous', at(-1).title])
      }
      const order = current >= 0 ? [list[current], ...list.slice(current + 1), ...list.slice(0, current).reverse()] : list
      return [...out, ...order.map((it): [string] => [it.title])]
    }
    case 'status': {
      const fields = ctx.projects.flatMap((p) => p.statusFields).filter((sf) => !f.statusField || sf.name === f.statusField)
      return plain(fields.flatMap((sf) => sf.options))
    }
    case 'priority': return plain(ctx.projects.flatMap((p) => p.priority?.options ?? []))
    case 'size': return project((c) => cardValues(c)?.size)
    case 'estimate': return project((c) => cardValues(c)?.estimate)
    case 'target': return [['@today', 'Today'], ['<@today', 'Overdue'], ['@today..@today+7d', 'In the next week']]
  }
  return []
}

const iconOf = (f: Field): QuerySuggestion['icon'] =>
  f.role === 'iteration' ? 'iterations' : f.role === 'target' || f.name === 'updated' ? 'calendar' : f.name === 'label' ? 'tag' : f.name === 'assignee' ? 'person' : 'filter'
/** A field's first three values, beside its name: none of the comparisons (">=@today-7d"). */
const glimpse = (f: Field, cards: Card[], ctx: QueryContext) => {
  const values = valuesFor(f, cards, ctx).filter(([v]) => !/^[<>]/.test(v)).slice(0, 3).map(([v]) => v)
  return values.length > 0 ? values.join(', ') : undefined
}
const quote = (v: string) => (/[\s,]/.test(v) ? `"${v}"` : v)
const shift = (hits: number[], by: number) => hits.map((h) => h + by)

/**
 * Every field name when nothing is typed, uncut, so the bar shows what can be filtered; field names for a partial
 * name; a field's values once the text has "field:". Empty for plain words.
 */
export function querySuggestions(input: string, cards: Card[], ctx: QueryContext): QuerySuggestions {
  const text = input.trimStart()
  if (text === '') {
    return { group: 'Fields', list: fieldsOf(ctx).map((f) => ({ insert: `${f.name}:`, label: `${f.name}:`, hits: [], hint: glimpse(f, cards, ctx), icon: iconOf(f), score: 0 })) }
  }
  if (/\s/.test(text.replace(/"[^"]*"?/g, '""'))) return NONE
  const negated = text.startsWith('-')
  const body = negated ? text.slice(1) : text
  const minus = negated ? '-' : ''
  const fields = fieldsOf(ctx)
  const colon = body.indexOf(':')
  // Values match from their start for a single letter; scattered or inside a word from two.
  const good = (m: { score: number } | null, q: string) => m !== null && (m.score === 0 || q.length >= 2)

  if (colon < 0) {
    const matched = fields
      .map((f, i) => ({ f, i, m: fuzzyMatch(f.name, body) }))
      .filter((x) => good(x.m, body))
      .sort((a, b) => a.m!.score - b.m!.score || a.i - b.i)
    const list: QuerySuggestion[] = []
    for (const { f, m } of matched) {
      list.push({ insert: `${minus}${f.name}:`, label: `${minus}${f.name}:`, hits: shift(m!.hits, minus.length), hint: glimpse(f, cards, ctx), icon: iconOf(f), score: m!.score })
      if (f.emptyable && !negated) {
        list.push({ insert: `no:${f.name}`, label: `no:${f.name}`, hits: shift(m!.hits, 3), icon: iconOf(f), score: m!.score })
        list.push({ insert: `has:${f.name}`, label: `has:${f.name}`, hits: shift(m!.hits, 4), icon: iconOf(f), score: m!.score })
      }
    }
    return { group: 'Fields', list: list.slice(0, QUERY_PER_GROUP) }
  }

  const name = body.slice(0, colon).toLowerCase()
  const partial = body.slice(colon + 1).replace(/"/g, '')
  const prefix = `${minus}${body.slice(0, colon + 1)}`
  if (name === 'no' || name === 'has') {
    const list = fields.filter((f) => f.emptyable)
      .map((f, i) => ({ f, i, m: fuzzyMatch(f.name, partial) }))
      .filter((x) => good(x.m, partial))
      .sort((a, b) => a.m!.score - b.m!.score || a.i - b.i)
      // The minus stays: "-has:label" is the opposite of "has:label".
      .map(({ f, m }) => ({
        insert: `${minus}${name}:${f.name}`, label: `${minus}${name}:${f.name}`,
        hits: [...Array(minus.length + name.length + 1).keys(), ...shift(m!.hits, minus.length + name.length + 1)],
        icon: iconOf(f), score: m!.score, exact: f.name === partial.trim().toLowerCase(),
      }))
    return { group: 'Fields', list: list.slice(0, QUERY_PER_GROUP) }
  }
  const field = fields.find((f) => f.name === name)
  if (!field) return NONE
  const head = [...Array(prefix.length).keys()]
  const list = valuesFor(field, cards, ctx)
    .map(([v, hint], i) => ({ v, hint, i, m: fuzzyMatch(v, partial), exact: v.toLowerCase() === partial.trim().toLowerCase() }))
    .filter((x) => good(x.m, partial))
    // A value typed in full first, whatever the board's order; then by how well it matched.
    .sort((a, b) => Number(b.exact) - Number(a.exact) || a.m!.score - b.m!.score || a.i - b.i)
    .map(({ v, hint, m, exact }) => {
      const q = quote(v)
      return {
        insert: `${prefix}${q}`, label: `${prefix}${q}`, hits: [...head, ...shift(m!.hits, prefix.length + (q === v ? 0 : 1))],
        hint, icon: iconOf(field), exact, score: m!.score,
      }
    })
  return { group: field.display, list: list.slice(0, QUERY_PER_GROUP) }
}
