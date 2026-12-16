import type { Board, Card, Lane, RowKind } from '../domain/types'
import { urgentSignal } from './cardSize'
import { overdueChild } from './parents'
import { cardTargetDate, cardValues, dueText, failingOpenPull } from './signal'
import { dueSignal, localDate, workingDaysSince } from './time'

/** A card the brief names: its key on the board, its number, and the card as it was when the brief was written. */
export interface CardRef { key: string; number: number; card: Card }
export type SentencePart = { text: string } | { ref: CardRef }
export type Sentence = SentencePart[]
/** The written brief: up to four sentences, how many open items it leaves out, and when it was written. */
export interface Brief { sentences: Sentence[]; rest: number; writtenAt: Date }

export interface BriefOptions {
  /** At most this many sentences (4). */
  maxSentences?: number
}

const MAX_SENTENCES = 4
/** At most this many references in one combined sentence; the others are counted. */
const MAX_LISTED = 3
/** An in-progress item that has not moved for this many working days is named. */
const STALE_DAYS = 3
const ROWS: RowKind[] = ['bugs', 'work', 'reviews']
const OPEN: Lane[] = ['next', 'progress']
/** Later sentences open on these, in turn. */
const LEADS = ['Then', 'After that,', 'Also,']
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const count = (n: number) => COUNT[n] ?? String(n)

/** `sub` is the number of the overdue sub-issue of mine a parent is named for, else null. */
type Entry = { card: Card; overdue: number; due: number; stale: number; sub: number | null }
type Group = 'overdue' | 'failing' | 'reviews' | 'due' | 'stale'

const ref = (card: Card): SentencePart => ({ ref: { key: card.key, number: card.item.number, card } })
const t = (text: string): SentencePart => ({ text })

/** When the item last moved on its own project, else when it last changed. */
function movedOn(card: Card): string {
  return localDate(new Date(cardValues(card)?.updatedAt ?? card.item.updatedAt))
}

/** "was due yesterday" / "is overdue 3 days", in the app's own due words. */
function overdueWords(days: number, date: string): string {
  return days === 1 ? 'was due yesterday' : `is overdue ${dueText('overdue', days, date).slice('Overdue '.length)}`
}
/** "due today" / "due tomorrow". */
const dueWords = (days: number, date: string) => dueText('due_soon', days, date).toLowerCase()

/** "a, b and c", or "a, b, c and two more" past MAX_LISTED. */
function list(items: SentencePart[][]): SentencePart[] {
  const shown = items.slice(0, MAX_LISTED)
  const hidden = items.length - shown.length
  const parts: SentencePart[][] = hidden > 0 ? [...shown, [t(`${count(hidden)} more`)]] : shown
  return parts.flatMap((p, i) => [...(i === 0 ? [] : [t(i === parts.length - 1 ? ' and ' : ', ')]), ...p])
}

/** The reason the first item comes first: the clause after "Start with #N.". */
function reason(group: Group, e: Entry): string {
  const date = cardTargetDate(e.card) ?? ''
  const item = e.card.item
  let clause: string
  switch (group) {
    case 'overdue':
      clause = e.sub !== null ? `its sub-issue #${e.sub} ${overdueWords(e.overdue, date)}`
        : e.overdue === 1 ? 'it was due yesterday' : `it's ${dueText('overdue', e.overdue, date).toLowerCase()}`
      break
    case 'failing':
      clause = item.kind === 'pr' ? 'its checks are failing'
        : failingOpenPull(item) ? 'checks are failing on its pull request'
          : 'checks are failing on one of its sub-issues'
      break
    // A login is never capitalised, so it never opens a sentence.
    case 'reviews': return e.card.requestedBy ? `Review requested by ${e.card.requestedBy}.` : 'Your review is waiting.'
    case 'due': clause = `it's ${dueWords(e.due, date)}`; break
    case 'stale': clause = `it hasn't moved in ${e.stale} working days`; break
  }
  const sentence = e.card.isBug ? `It's a bug, and ${clause}` : clause[0].toUpperCase() + clause.slice(1)
  return `${sentence}.`
}

/** One sentence for a group's items after the lead; `more` when the group's first item was already named. */
function groupSentence(group: Group, items: Entry[], lead: string, more: boolean): Sentence {
  const n = items.length
  const moreWord = more ? 'more ' : ''
  switch (group) {
    case 'overdue':
      if (n === 1) {
        const e = items[0]
        const whose = e.sub !== null ? `whose sub-issue #${e.sub}` : 'which'
        return [t(`${lead} `), ref(e.card), t(`, ${whose} ${overdueWords(e.overdue, cardTargetDate(e.card) ?? '')}.`)]
      }
      return [
        t(`${lead} ${count(n)} ${moreWord}are overdue: `),
        ...list(items.map((e) => [
          ref(e.card), t(` (${e.sub !== null ? `#${e.sub}, ` : ''}${e.overdue} ${e.overdue === 1 ? 'day' : 'days'})`),
        ])), t('.'),
      ]
    case 'failing':
      if (n === 1) return [t(`${lead} fix the checks on `), ref(items[0].card), t('.')]
      return [t(`${lead} checks are failing on `), ...list(items.map((e) => [ref(e.card)])), t('.')]
    case 'reviews': {
      const from = (e: Entry): SentencePart[] => [ref(e.card), ...(e.card.requestedBy ? [t(` from ${e.card.requestedBy}`)] : [])]
      if (n === 1 && !more) {
        const who = items[0].card.requestedBy
        return [t(`${lead} review `), ref(items[0].card), t(who ? ` for ${who}.` : '.')]
      }
      const noun = n === 1 ? 'review is' : 'reviews are'
      return [t(`${lead} ${count(n)} ${moreWord}${noun} waiting: `), ...list(items.map(from)), t('.')]
    }
    case 'due':
      return [
        t(`${lead} `),
        ...list(items.map((e) => [ref(e.card), t(` is ${dueWords(e.due, cardTargetDate(e.card) ?? '')}`)])), t('.'),
      ]
    case 'stale':
      return [t(`${lead} `), ref(items[0].card), t(` hasn't moved in ${items[0].stale} working days.`)]
  }
}

/**
 * The brief at the top of "Your day", written from rules and fixed templates: no model, no network. In order:
 * overdue work (bugs first, then the most overdue), failing checks, reviews asked of me (oldest first), work due
 * today or tomorrow, and the oldest in-progress item that has not moved for three working days; with none of
 * those, the top of Next. One sentence per kind, similar items combined, at most four; `rest` counts the open
 * items it does not name.
 */
export function writeBrief(board: Board, now: Date, opts: BriefOptions = {}): Brief {
  const max = opts.maxSentences ?? MAX_SENTENCES
  // Each open item once, in board order (bugs, work, reviews; Next, then In progress).
  const seen = new Set<string>()
  const open: Card[] = []
  for (const row of ROWS) {
    for (const lane of OPEN) {
      for (const card of board.cells[row][lane]) {
        if (seen.has(card.item.id)) continue
        seen.add(card.item.id)
        open.push(card)
      }
    }
  }

  const groups: Record<Group, Entry[]> = { overdue: [], failing: [], reviews: [], due: [], stale: [] }
  for (const card of open) {
    const signal = urgentSignal(card, now)
    const due = dueSignal(cardTargetDate(card), now)
    const entry: Entry = { card, overdue: 0, due: 0, stale: 0, sub: null }
    // A parent overdue only through a sub-issue of mine is named for that sub-issue.
    const late = signal?.kind === 'overdue' && due?.kind !== 'overdue' && card.parent ? overdueChild(card.parent, now) : null
    if (signal?.kind === 'overdue' && due?.kind === 'overdue') groups.overdue.push({ ...entry, overdue: due.days })
    else if (late) groups.overdue.push({ ...entry, overdue: late.days, sub: late.item.number })
    else if (signal?.kind === 'checks_failing') groups.failing.push(entry)
    else if (signal?.kind === 'needs_me') groups.reviews.push(entry)
    else if (signal?.kind === 'due_soon' && due && due.days <= 1) groups.due.push({ ...entry, due: due.days })
    else if (card.lane === 'progress' && card.row !== 'reviews') {
      const stale = workingDaysSince(movedOn(card), now)
      if (stale >= STALE_DAYS) groups.stale.push({ ...entry, stale })
    }
  }
  // Sorts are stable, so ties keep board order.
  groups.overdue.sort((a, b) => Number(b.card.isBug) - Number(a.card.isBug) || b.overdue - a.overdue)
  // TODO: order by when the review was requested once that time is fetched; the pull request's last update
  // stands in for it until then.
  groups.reviews.sort((a, b) => Date.parse(a.card.item.updatedAt) - Date.parse(b.card.item.updatedAt))
  groups.due.sort((a, b) => a.due - b.due || Number(b.card.isBug) - Number(a.card.isBug))
  groups.stale.sort((a, b) => b.stale - a.stale)
  groups.stale.splice(1)

  const order: Group[] = ['overdue', 'failing', 'reviews', 'due', 'stale']
  const sentences: Sentence[] = []
  const lead = () => LEADS[sentences.length - 1] ?? LEADS[LEADS.length - 1]
  for (const group of order) {
    const items = groups[group]
    if (items.length === 0 || sentences.length >= max) continue
    if (sentences.length === 0) {
      sentences.push([t('Start with '), ref(items[0].card), t(`. ${reason(group, items[0])}`)])
      if (items.length > 1 && sentences.length < max) sentences.push(groupSentence(group, items.slice(1), lead(), true))
    } else {
      sentences.push(groupSentence(group, items, lead(), false))
    }
  }
  if (sentences.length === 0) {
    const top = ROWS.map((row) => board.cells[row].next[0]).find(Boolean)
    // "Nothing is on fire" only when there is work at all.
    sentences.push(top ? [t('Nothing is on fire. Next up is '), ref(top), t('.')]
      : [t(open.length > 0 ? 'Nothing is on fire. Your Next is empty.' : 'Your Next is empty.')])
  }

  const named = new Set(sentences.flat().flatMap((p) => ('ref' in p ? [p.ref.card.item.id] : [])))
  return { sentences, rest: open.filter((c) => !named.has(c.item.id)).length, writtenAt: now }
}

/** A sentence as plain text, each reference as "#N". */
export const sentenceText = (s: Sentence) => s.map((p) => ('ref' in p ? `#${p.ref.number}` : p.text)).join('')
/** Every sentence as plain text. */
export const briefText = (b: Brief) => b.sentences.map(sentenceText)

const SHORT = 24
/** A short fragment of a title for a reference: whole when short, else cut at a word with an ellipsis. */
export function shortTitle(title: string): string {
  if (title.length <= SHORT) return title
  const cut = title.slice(0, SHORT)
  const space = cut.lastIndexOf(' ')
  return `${(space > 8 ? cut.slice(0, space) : cut.slice(0, SHORT - 1)).trimEnd()}…`
}
