import type { Board, Card, ProjectMeta, ReviewItem, WeekStart, WorkItem } from '../domain/types'
import { dedupItems } from './board'
import { weekBarStart } from './browse'
import { isBug } from './bugs'
import { chooseValues } from './projectChoice'
import { addDays, dayNumber, localDate, weekOf } from './time'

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

/**
 * The week the recap covers: its first day (YYYY-MM-DD, local) up to now, the same week the week bar shows. A Monday
 * week on a weekend is the week just ended.
 */
export const recapStart = (now: Date, start: WeekStart = 'monday'): string => weekBarStart(localDate(now), start)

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
/**
 * An item the script names: its number, link, title as a list shows it (cleanTitle), kind, and its project's colour
 * (ProjectMeta.colorIndex; null outside the user's projects).
 */
export interface Ref { number: number; url: string; title: string; kind: RefKind; colorIndex: number | null }
/** A piece of a spoken sentence: plain words, a stressed count, or an item's number (shown with its project's colour). */
export type Part = { text: string } | { strong: string } | { ref: Ref }
/** One day to tell: what closed that day and the PRs reviewed; today also what is still going and waits on review. */
export interface Topic {
  /** The day, YYYY-MM-DD local; "quiet" for a week with nothing to tell. */
  id: string
  kind: 'day' | 'today' | 'quiet'
  /** "Monday", "Today", or "This week" when quiet. */
  label: string
  /** The day, YYYY-MM-DD local; null when quiet. */
  date: string | null
  /** What the day holds, counted by kind for the heading ("3 bugs fixed, 1 PR merged, 2 PRs reviewed"); null when none. */
  tally: string | null
  /** The sentences to say, in parts. */
  say: Part[]
  /** Every item the day covers, the folded ones too, in the order said. */
  items: Ref[]
}
/** One project's share of the week's done work, for the bar over the script. */
export interface Share { id: string | null; label: string; colorIndex: number | null; done: number }
/** The week so far as a script to read out: the counts, where the done work went, then the days in order. */
export interface Script {
  /** The week's Monday and the day it was built, YYYY-MM-DD, local. */
  monday: string; today: string
  counts: { done: number; reviewed: number; going: number; waiting: number }
  /** The done work by project, the busiest first, work in no project last. */
  projects: Share[]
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

/** A day's closed work and reviews counted by kind, in the order said: "3 bugs fixed, 4 issues closed, 2 PRs reviewed". */
function tally(closed: WorkItem[], reviewed: number): string | null {
  const count = (k: RefKind) => closed.filter((c) => doneKind(c) === k).length
  const parts = [
    [count('bug'), 'bug', 'fixed'], [count('done'), 'issue', 'closed'], [count('merged'), 'PR', 'merged'],
    [count('reverted'), 'change', 'reverted'], [reviewed, 'PR', 'reviewed'],
  ] as const
  const said = parts.filter(([n]) => n > 0).map(([n, what, verb]) => `${plural(n, what)} ${verb}`)
  return said.length > 0 ? said.join(', ') : null
}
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

/** Each item's project colour, set while a script is built. */
type Colours = ReadonlyMap<string, number | null>
const refOf = (item: WorkItem, kind: RefKind, colours: Colours): Ref => ({
  number: item.number, url: item.url, title: cleanTitle(reverted(item.title) ?? item.title), kind,
  colorIndex: colours.get(item.id) ?? null,
})
/** An item said in a sentence: its title, then its number. */
const named = (item: WorkItem, kind: RefKind, colours: Colours): Phrase =>
  [words(`${sentenceTitle(reverted(item.title) ?? item.title)} `), { ref: refOf(item, kind, colours) }]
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
function clauses(items: WorkItem[], seed: number, salt: string, colours: Colours): Phrase {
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
    if (last?.verb === verb) last.parts.push(named(item, doneKind(item), colours))
    else out.push({ verb, parts: [named(item, doneKind(item), colours)], bugs: verb === 'fixed' })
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
export function reviewDays(reviews: ReviewItem[], monday: string, now: Date): Map<string, Set<string>> {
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
function namedList(items: WorkItem[], kind: (i: WorkItem) => RefKind, colours: Colours): Phrase {
  const phrases = items.slice(0, RECAP_NAMED).map((i) => named(i, kind(i), colours))
  const rest = items.slice(RECAP_NAMED)
  if (rest.length > 0) phrases.push(others(rest))
  return list(phrases)
}

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long' })
const weekdayName = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return WEEKDAY.format(new Date(y, m - 1, d))
}

/**
 * The week so far as a script to read out at the standup, told by day: one topic per day that has something, in
 * order, each saying what closed that day (each number carrying its project's colour, bugs first, up to three named, the
 * rest folded) and how many PRs were reviewed; today, always last, also what is still going and what waits on
 * review. Past days with nothing are left out; a week with nothing at all says so. "#n" references only. The same
 * data gives the same script: the wording varies by week and day, never at random.
 */
export function buildScript(data: RecapData, now: Date): Script {
  const monday = recapStart(now, weekOf(data.board.mode).start)
  const today = localDate(now)
  const seed = dayNumber(monday)
  const items = dedupItems(data.items)

  const done = doneThisWeek(items, monday, now)
  const groups = groupByProject(done, data.projects)
  const reviewing = reviewDays(data.reviews, monday, now)
  const waiting = waitingOnReview(items)
  const going = stillGoing(data.board, new Set(waiting.map((w) => w.id)))
  // Every item named takes the colour of the project it shows in, the open ones too.
  const colours: Colours = new Map([...groupByProject([...going, ...waiting], data.projects), ...groups]
    .flatMap((g) => g.items.map((i) => [i.id, g.colorIndex] as const)))

  const topics: Topic[] = []
  const last = Math.max(dayNumber(today) - dayNumber(monday), 0)
  for (let i = 0; i <= last; i++) {
    const date = addDays(monday, i)
    const isToday = date === today
    const closed = done.filter((d) => localDate(new Date(d.closedAt!)) === date).sort(byKind)
    const reviewed = [...reviewing.values()].filter((days) => days.has(date)).length
    const say: Phrase = []
    if (closed.length > 0) {
      say.push(...sentence(clauses(closed, seed, date, colours)))
      if (reviewed > 0) say.push(words(', and reviewed '), { strong: plural(reviewed, 'PR') })
      say.push(words('.'))
    } else if (reviewed > 0) {
      say.push(words('Reviewed '), { strong: plural(reviewed, 'PR') }, words(` for ${pick(['the team', 'others'], seed, date)}.`))
    }
    const refs = closed.map((d) => refOf(d, doneKind(d), colours))
    if (isToday) {
      if (going.length > 0) {
        if (say.length > 0) say.push(words(' '))
        say.push(words(`${pick(['Still working on', 'Still busy with'], seed, 'going')} `), ...namedList(going, openKind, colours), words('.'))
        refs.push(...going.map((g) => refOf(g, openKind(g), colours)))
      }
      if (waiting.length > 0) {
        if (say.length > 0) say.push(words(' '))
        say.push(...sentence(namedList(waiting, () => 'review', colours)),
          words(waiting.length === 1 ? ' waits on a review.' : ' wait on a review.'))
        refs.push(...waiting.map((w) => refOf(w, 'review', colours)))
      }
    }
    if (say.length === 0) continue
    topics.push({
      id: date, kind: isToday ? 'today' : 'day', label: isToday ? 'Today' : weekdayName(date), date, tally: tally(closed, reviewed), say,
      items: refs,
    })
  }
  if (topics.length === 0) {
    topics.push({ id: 'quiet', kind: 'quiet', label: 'This week', date: null, tally: null, say: [words('Quiet week so far: nothing closed yet.')], items: [] })
  }
  return {
    monday, today,
    counts: { done: done.length, reviewed: reviewing.size, going: going.length, waiting: waiting.length },
    projects: groups.map((g) => ({ id: g.id, label: g.title ?? 'Outside my projects', colorIndex: g.colorIndex, done: g.items.length })),
    topics,
  }
}

/** A part as plain text: a number as "#n". */
const partText = (p: Part) => ('text' in p ? p.text : 'strong' in p ? p.strong : `#${p.ref.number}`)
/** A topic's sentence as plain text. */
export const sayText = (t: Topic) => t.say.map(partText).join('')

/** The script as plain text to paste: one line per day, "Monday: what to say". */
export const scriptText = (s: Script) => s.topics.map((t) => `${t.label}: ${sayText(t)}`).join('\n')
