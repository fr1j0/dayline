import type { Board, Card, ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
import { dedupItems } from './board'
import { weekBarMonday } from './browse'
import { isBug } from './bugs'
import { chooseValues } from './projectChoice'
import { addDays, dayNumber, localDate } from './time'

/**
 * What the weekly recap reads: the fetched items and reviews, which reach back to the week's Monday, and today's
 * board over every project, whose In progress lanes are what is still going.
 */
export interface RecapData {
  items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]
  board: Board
}

/** Items a topic names before folding the rest into "and N other things". */
export const RECAP_NAMED = 3

/** The week the recap covers: its Monday (YYYY-MM-DD, local) up to now. On a weekend, the week just ended. */
export const recapMonday = (now: Date): string => weekBarMonday(localDate(now))

const COMMIT_TYPES = 'feat|fix|chore|docs|refactor|test|tests|perf|build|ci|style|revert|deps|hotfix'
const PREFIX = new RegExp(`^\\s*(?:${COMMIT_TYPES})(?:\\([^)]*\\))?!?\\s*:\\s*`, 'i')
const ID = '[A-Z][A-Z0-9]*-\\d+'
// A ticket id at the end: in brackets ("(ACME-123)", "[OPS-9]", "(#12)"), or bare after a dash, bar or colon
// ("- APP-4"). A bare one needs that separator, so "UTF-8" or "ISO-8601" ending a title stays.
const TICKET = new RegExp(`\\s*(?:(?:[-–—|:]\\s*)?(?:\\(\\s*${ID}\\s*\\)|\\[\\s*${ID}\\s*\\]|\\(#\\d+\\))|[-–—|:]\\s*${ID})\\s*$`)
const isUpper = (ch: string | undefined) => ch !== undefined && ch !== ch.toLowerCase() && ch === ch.toUpperCase()

/**
 * Words that keep their capital at the start of a title: languages, days, months, and the platforms, tools and
 * companies a title is likely to start with. Matched on the whole first word, as written. Words that double as a
 * verb or an ordinary word (React, Swift, Rust, May, March) are left out: a title starting with one is more often
 * the ordinary word.
 */
export const PROPER_NOUNS: ReadonlySet<string> = new Set([
  'Arabic', 'English', 'Spanish', 'French', 'German', 'Chinese', 'Japanese', 'Thai', 'Hindi', 'Urdu', 'Russian', 'Portuguese',
  'Italian', 'Korean',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
  'January', 'February', 'April', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
  'Android', 'Apple', 'Google', 'Microsoft', 'Windows', 'Mac', 'macOS', 'Xcode', 'Kotlin', 'Tauri',
  'TypeScript', 'JavaScript', 'Slack', 'Figma',
])

/**
 * Whether the title's first word keeps its capital: "I" and its contractions (I'm, I've), a word with a capital
 * or a digit after its first letter (iOS, GitHub, V2), or a proper noun from PROPER_NOUNS.
 */
function keepsCapital(title: string): boolean {
  const word = title.split(/\s/, 1)[0]
  if (/^I(['’]\p{L}+)?$/u.test(word)) return true
  const [, ...rest] = [...word]
  if (/[\p{Lu}\p{N}]/u.test(rest.join(''))) return true
  return PROPER_NOUNS.has(word.replace(/[^\p{L}\p{N}]+$/u, ''))
}

/** A title as a list shows it: no conventional-commit prefix, no trailing ticket id or period, its capital kept. */
export function cleanTitle(title: string): string {
  let t = title.trim().replace(PREFIX, '')
  for (let was = ''; was !== t;) {
    was = t
    t = t.replace(TICKET, '').trim()
  }
  t = t.replace(/[.\s]+$/, '')
  return t === '' ? title.trim() : t
}

/**
 * A title as it reads inside a sentence: cleaned (cleanTitle), and its first letter lowercased unless the first word
 * keeps its capital (see keepsCapital).
 */
export function sentenceTitle(title: string): string {
  const t = cleanTitle(title)
  const [first] = [...t]
  return isUpper(first) && !keepsCapital(t) ? first.toLowerCase() + t.slice(first.length) : t
}

type Kind = 'bug' | 'feature' | 'task' | 'pr'
const RANK: Record<Kind, number> = { bug: 0, feature: 1, task: 2, pr: 3 }

function kindOf(item: WorkItem): Kind {
  if (item.kind === 'pr') return 'pr'
  if (isBug(item)) return 'bug'
  if (item.issueType !== null) return item.issueType === 'Feature' ? 'feature' : 'task'
  return item.labels.some((l) => ['feature', 'enhancement'].includes(l.toLowerCase())) ? 'feature' : 'task'
}

/** A deterministic pick, the same for the same week and the same place in the text: never Math.random. */
function pick<T>(options: T[], seed: number, salt: string): T {
  let h = seed | 0
  for (const ch of salt) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0
  return options[Math.abs(h) % options.length]
}

/** What an item's number stands for, which its icon shows: done, fixed, merged, reverted, still open or in review. */
export type RefKind = 'bug' | 'done' | 'merged' | 'reverted' | 'open' | 'review'
/** An item the script names: its number, link, title as a list shows it (cleanTitle) and kind. */
export interface Ref { number: number; url: string; title: string; kind: RefKind }
/** A piece of a spoken sentence: plain words, a stressed count, or an item's number. */
export type Part = { text: string } | { strong: string } | { ref: Ref }
/** One thing to say: a project's done work, the reviews, what is still going, what waits on review. */
export interface Topic {
  id: string
  kind: 'project' | 'outside' | 'reviews' | 'going' | 'waiting' | 'quiet'
  label: string
  /** The project's colour (ProjectMeta.colorIndex); null for anything that is not a project. */
  colorIndex: number | null
  /** The sentence to say, in parts. */
  say: Part[]
  /** Every item the topic covers, the folded ones too, in the order said. */
  items: Ref[]
}
/** One day of the week strip: what closed that day, each by its project's colour, and the PRs reviewed. */
export interface Day {
  /** YYYY-MM-DD, local. */
  date: string
  /** One per item done that day, in the order done: its project's colour, null for no project. */
  done: (number | null)[]
  reviewed: number
}
/** The week so far as a script to read out: the counts, the days, then the topics in order. */
export interface Script {
  /** The week's Monday and the day it was built, YYYY-MM-DD, local. */
  monday: string; today: string
  counts: { done: number; reviewed: number; going: number; waiting: number }
  /** Monday to Friday, then Saturday and Sunday only when something happened on them. */
  days: Day[]
  topics: Topic[]
}

type Phrase = Part[]
const words = (text: string): Part => ({ text })

/** "a", "a and b", "a, b, and c"; clauses, each with its own list inside, always take the comma: "a, and b". */
function list(phrases: Phrase[], comma = phrases.length > 2): Phrase {
  const out: Phrase = []
  phrases.forEach((p, i) => {
    if (i > 0) out.push(words(i < phrases.length - 1 ? ', ' : comma ? ', and ' : ' and '))
    out.push(...p)
  })
  return out
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
// A revert, as "revert: X", "revert(scope): X" or GitHub's own 'Revert "X"' (the word, then a quote). An ordinary
// title that starts with the word ("Revert button misplaced") is not one.
const REVERT = /^\s*(?:[Rr][Ee][Vv][Ee][Rr][Tt](?:\([^)]*\))?!?\s*:\s*|Revert\s+(?=["“]))/
/** What a revert took back, unquoted; null when the title is not a revert. */
function reverted(title: string): string | null {
  const m = REVERT.exec(title)
  if (!m) return null
  const rest = title.slice(m[0].length).trim().replace(/^["“'](.*)["”']$/, '$1').trim()
  return rest === '' ? null : rest
}
const isRevert = (i: WorkItem) => reverted(i.title) !== null

/** Done work's kind of number: a revert, a fixed bug, a merged PR, or anything else finished. */
const doneKind = (i: WorkItem): RefKind => (isRevert(i) ? 'reverted' : isBug(i) ? 'bug' : i.kind === 'pr' ? 'merged' : 'done')
/** Open work's: a PR in review, a bug, or anything else still open. */
const openKind = (i: WorkItem): RefKind => (i.kind === 'pr' ? 'review' : isBug(i) ? 'bug' : 'open')

const refOf = (item: WorkItem, kind: RefKind): Ref =>
  ({ number: item.number, url: item.url, title: cleanTitle(reverted(item.title) ?? item.title), kind })
/** An item said in a sentence: its title, then its number. */
const named = (item: WorkItem, kind: RefKind): Phrase =>
  [words(`${sentenceTitle(reverted(item.title) ?? item.title)} `), { ref: refOf(item, kind) }]
/** The rest, folded: "2 other bugs" when they are all bugs, otherwise "2 other things". */
const others = (rest: WorkItem[]): Phrase => [words(plural(rest.length, rest.every(isBug) ? 'other bug' : 'other thing'))]

/** Closed or merged inside the week: on or after its Monday (local), and not after now. */
function inWeek(iso: string | null, monday: string, now: Date): boolean {
  if (!iso) return false
  const at = new Date(iso)
  return localDate(at) >= monday && at.getTime() <= now.getTime()
}

/**
 * Done this week: issues assigned to the user that closed as completed, and the user's own pull requests that
 * merged. A merged pull request that closed one of those issues is told through the issue.
 */
export function doneThisWeek(items: WorkItem[], monday: string, now: Date): WorkItem[] {
  const issues = items.filter((i) => i.kind === 'issue' && i.state === 'closed' && i.closedReason === 'completed'
    && i.reasons.includes('assigned') && inWeek(i.closedAt, monday, now))
  const told = new Set(issues.flatMap((i) => i.pulls.map((p) => p.url)))
  const pulls = items.filter((i) => i.kind === 'pr' && i.state === 'merged' && i.reasons.includes('created')
    && inWeek(i.closedAt, monday, now) && !told.has(i.url))
  return [...issues, ...pulls]
}

const byKind = (a: WorkItem, b: WorkItem) => RANK[kindOf(a)] - RANK[kindOf(b)]
  || (a.closedAt ?? '').localeCompare(b.closedAt ?? '') || a.repo.localeCompare(b.repo) || a.number - b.number

interface Group { id: string | null; title: string | null; colorIndex: number | null; items: WorkItem[] }

/**
 * Done work by the project it shows in (the most recently updated one), keyed by the project's id and named by its
 * title, the busiest first; work in no project, or in one whose fields were not fetched, last.
 */
function groupByProject(done: WorkItem[], projects: ProjectMeta[]): Group[] {
  const metas = new Map(projects.map((p) => [p.id, p]))
  const groups = new Map<string | null, Group>()
  for (const item of done) {
    const chosen = chooseValues(item, null).values?.projectId ?? null
    const meta = chosen !== null ? metas.get(chosen) : undefined
    const id = meta ? meta.id : null
    const group = groups.get(id) ?? { id, title: meta?.title ?? null, colorIndex: meta?.colorIndex ?? null, items: [] }
    group.items.push(item)
    groups.set(id, group)
  }
  return [...groups.values()]
    .map((g) => ({ ...g, items: [...g.items].sort(byKind) }))
    .sort((a, b) => (a.id === null ? 1 : 0) - (b.id === null ? 1 : 0) || b.items.length - a.items.length
      || (a.title ?? '').localeCompare(b.title ?? '') || (a.id ?? '').localeCompare(b.id ?? ''))
}

/**
 * One group's clauses: "fixed a #1, b #2, and 2 other bugs, and shipped c #3". Bugs come first, so the folded bugs
 * join the bugs named; anything else folded joins the last clause that is not about bugs. Folded reverts come last:
 * into a reverted clause that already ends the list ("reverted a, b, and 2 other reverts"), otherwise as a clause
 * of their own ("and reverted 2 other changes").
 */
function clauses(items: WorkItem[], seed: number, salt: string): Phrase {
  const shown = items.slice(0, RECAP_NAMED)
  const rest = items.slice(RECAP_NAMED)
  const restReverts = rest.filter(isRevert)
  const restBugs = rest.filter((i) => !isRevert(i) && isBug(i))
  const restOther = rest.filter((i) => !isRevert(i) && !isBug(i))
  const built = pick(['shipped', 'finished'], seed, `${salt}:built`)
  const verbs: Record<Kind, string> = { bug: 'fixed', feature: built, task: built, pr: 'merged' }
  const out: { verb: string; parts: Phrase[]; bugs: boolean }[] = []
  for (const item of shown) {
    const verb = isRevert(item) ? 'reverted' : verbs[kindOf(item)]
    const last = out[out.length - 1]
    if (last?.verb === verb) last.parts.push(named(item, doneKind(item)))
    else out.push({ verb, parts: [named(item, doneKind(item))], bugs: verb === 'fixed' })
  }
  if (restBugs.length > 0) out.find((c) => c.bugs)?.parts.push(others(restBugs))
  if (restOther.length > 0) {
    const target = [...out].reverse().find((c) => !c.bugs)
    if (target) target.parts.push(others(restOther))
    else out.push({ verb: pick(['wrapped up', 'closed out'], seed, `${salt}:rest`), parts: [others(restOther)], bugs: false })
  }
  if (restReverts.length > 0) {
    const last = out[out.length - 1]
    if (last?.verb === 'reverted') last.parts.push([words(plural(restReverts.length, 'other revert'))])
    else out.push({ verb: 'reverted', parts: [[words(plural(restReverts.length, 'other change'))]], bugs: false })
  }
  return list(out.map((c) => [words(`${c.verb} `), ...list(c.parts)]), true)
}

/** The review dates of the week, per PR. */
function reviewDays(reviews: ReviewItem[], monday: string, now: Date): Map<string, Set<string>> {
  const prs = new Map<string, Set<string>>()
  for (const r of reviews) {
    for (const d of r.submittedDates ?? (r.submittedAt ? [r.submittedAt] : [])) {
      if (!inWeek(d, monday, now)) continue
      const days = prs.get(r.pr.id) ?? new Set<string>()
      days.add(localDate(new Date(d)))
      prs.set(r.pr.id, days)
    }
  }
  return prs
}

/** The days of the week strip: Monday to Friday always, Saturday and Sunday when they hold something. */
function weekDays(monday: string, done: WorkItem[], colorOf: (i: WorkItem) => number | null, reviewed: Map<string, Set<string>>): Day[] {
  const days: Day[] = Array.from({ length: 7 }, (_, i) => ({ date: addDays(monday, i), done: [], reviewed: 0 }))
  const at = new Map(days.map((d) => [d.date, d]))
  const byTime = [...done].sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''))
  for (const item of byTime) at.get(localDate(new Date(item.closedAt!)))?.done.push(colorOf(item))
  for (const dates of reviewed.values()) for (const d of dates) { const day = at.get(d); if (day) day.reviewed += 1 }
  return days.filter((d, i) => i < 5 || d.done.length > 0 || d.reviewed > 0)
}

/** The user's own open pull requests, out of draft, that wait on a review. */
function waitingOnReview(items: WorkItem[]): WorkItem[] {
  return items
    .filter((i) => i.kind === 'pr' && i.state === 'open' && i.reasons.includes('created'))
    .filter((i) => {
      const own = i.pulls[0]
      return own && !own.isDraft && own.reviewDecision !== 'approved' && own.reviewDecision !== 'changes_requested'
    })
    .sort((a, b) => a.number - b.number)
}

/** In progress now, bugs first, as the board orders them, leaving out what waits on review. */
function stillGoing(board: Board, waiting: Set<string>): WorkItem[] {
  const cards: Card[] = [...board.cells.bugs.progress, ...board.cells.work.progress]
  const seen = new Set<string>()
  const out: WorkItem[] = []
  for (const { item } of cards) {
    if (seen.has(item.id) || waiting.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
  }
  return out
}

/** The sentence's first letter in capitals; the parts otherwise as they are. */
function sentence(parts: Phrase): Phrase {
  const [first, ...rest] = parts
  if (!first || !('text' in first)) return parts
  const [ch] = [...first.text]
  return [words(ch.toUpperCase() + first.text.slice(ch.length)), ...rest]
}

/** Up to three named, the rest folded. */
function namedList(items: WorkItem[], kind: (i: WorkItem) => RefKind): Phrase {
  const phrases = items.slice(0, RECAP_NAMED).map((i) => named(i, kind(i)))
  const rest = items.slice(RECAP_NAMED)
  if (rest.length > 0) phrases.push(others(rest))
  return list(phrases)
}

/**
 * The week so far as a script to read out at the standup: the counts, then one topic per project with done work
 * (busiest first), the reviews, what is still going and what waits on review; a quiet week says so. Each topic is
 * one spoken sentence or two, "#n" references only. The same data gives the same script: the wording varies by
 * week, never at random.
 */
export function buildScript(data: RecapData, now: Date): Script {
  const monday = recapMonday(now)
  const seed = dayNumber(monday)
  const items = dedupItems(data.items)
  const topics: Topic[] = []

  const done = doneThisWeek(items, monday, now)
  const groups = groupByProject(done, data.projects)
  const colours = new Map(groups.flatMap((g) => g.items.map((i) => [i.id, g.colorIndex] as const)))
  for (const g of groups) {
    const salt = g.id ?? ''
    const said = clauses(g.items, seed, salt)
    const lead: Phrase = g.items.length > 1
      ? [words(`I ${pick(['wrapped up', 'closed out', 'got through'], seed, `${salt}:lead`)} `), { strong: plural(g.items.length, 'thing') }, words('. ')]
      : []
    topics.push({
      id: g.id ?? 'outside', kind: g.id === null ? 'outside' : 'project', label: g.title ?? 'Outside my projects',
      colorIndex: g.colorIndex, say: [...lead, ...sentence(said), words('.')],
      items: g.items.map((i) => refOf(i, doneKind(i))),
    })
  }
  if (topics.length === 0) {
    topics.push({ id: 'quiet', kind: 'quiet', label: 'This week', colorIndex: null, say: [words('Quiet week so far: nothing closed yet.')], items: [] })
  }

  const reviewing = reviewDays(data.reviews, monday, now)
  const reviewed = reviewing.size
  if (reviewed > 0) {
    topics.push({
      id: 'reviews', kind: 'reviews', label: 'Reviews', colorIndex: null, items: [],
      say: [words('Reviewed '), { strong: plural(reviewed, 'PR') }, words(` for ${pick(['the team', 'others'], seed, 'reviews')}.`)],
    })
  }

  const waiting = waitingOnReview(items)
  const going = stillGoing(data.board, new Set(waiting.map((w) => w.id)))
  if (going.length > 0) {
    topics.push({
      id: 'going', kind: 'going', label: 'Still going', colorIndex: null, items: going.map((i) => refOf(i, openKind(i))),
      say: [words(`${pick(['Still working on', 'Still busy with'], seed, 'going')} `), ...namedList(going, openKind), words('.')],
    })
  }
  if (waiting.length > 0) {
    topics.push({
      id: 'waiting', kind: 'waiting', label: 'Waiting on review', colorIndex: null,
      items: waiting.map((i) => refOf(i, 'review')),
      say: [...sentence(namedList(waiting, () => 'review')), words(waiting.length === 1 ? ' waits on a review.' : ' wait on a review.')],
    })
  }
  return {
    monday, today: localDate(now),
    counts: { done: done.length, reviewed, going: going.length, waiting: waiting.length },
    days: weekDays(monday, done, (i) => colours.get(i.id) ?? null, reviewing),
    topics,
  }
}

/** A part as plain text: a number as "#n". */
const partText = (p: Part) => ('text' in p ? p.text : 'strong' in p ? p.strong : `#${p.ref.number}`)
/** A topic's sentence as plain text. */
export const sayText = (t: Topic) => t.say.map(partText).join('')

/** The script as plain text to paste: one line per topic, "Label: what to say". */
export const scriptText = (s: Script) => s.topics.map((t) => `${t.label}: ${sayText(t)}`).join('\n')
