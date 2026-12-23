import type { Person, TeamHistory } from '../domain/types'
import { TEAM_WEEKS } from './team'

/** A stretch of the day in whole hours of your time: `from` up to `to`, which is past 24 when it runs into the next day. */
export interface Hours { from: number; to: number }
/** Someone's usual hours, laid out around yours: before 0 is the evening before, past 24 the next morning. */
export interface TeamHours extends Hours { person: Person; shared: Hours | null }

const DAY = 24
/** Fewer days, or fewer hours in all, say too little about when someone works. */
const MIN_DAYS = 5
const MIN_HOURS = 12
/** The core of someone's day holds this much of what they do; the hours beside it join while at least half as busy. */
const CORE = 0.8
/** Spread over more of the day than this, it is no usual time at all. */
const MAX_LENGTH = 14
const TEAMMATES_SHOWN = 8

/** When someone usually works, in the time zone of this Mac, from what they did in the last four weeks; null with too little to tell, or no pattern in it. */
export function usualHours(times: string[], now: Date): Hours | null {
  const since = now.getTime() - TEAM_WEEKS * 7 * 86_400_000
  // An hour counts once a day, so one busy evening weighs no more than a quiet one.
  const days = new Set<string>()
  const seen = new Set<string>()
  const busy = Array.from({ length: DAY }, () => 0)
  for (const at of times) {
    const d = new Date(at)
    if (!(d.getTime() >= since)) continue
    const day = d.toDateString()
    const key = `${day} ${d.getHours()}`
    if (seen.has(key)) continue
    seen.add(key)
    days.add(day)
    busy[d.getHours()] += 1
  }
  if (days.size < MIN_DAYS || seen.size < MIN_HOURS) return null
  const sum = (from: number, length: number) => Array.from({ length }, (_, k) => busy[(from + k) % DAY]).reduce((a, b) => a + b, 0)
  for (let length = 1; length <= DAY; length += 1) {
    const starts = Array.from({ length: DAY }, (_, from) => ({ from, held: sum(from, length) })).sort((a, b) => b.held - a.held || a.from - b.from)
    if (starts[0].held < CORE * seen.size) continue
    let { from } = starts[0]
    let to = from + length
    const enough = starts[0].held / length / 2
    while (to - from < DAY && busy[(from + DAY - 1) % DAY] >= enough) from = from - 1
    while (to - from < DAY && busy[(to + DAY) % DAY] >= enough) to += 1
    if (to - from > MAX_LENGTH) return null
    return from < 0 ? { from: from + DAY, to: to + DAY } : { from, to }
  }
  return null
}

const overlap = (a: Hours, b: Hours): Hours | null => {
  const both = { from: Math.max(a.from, b.from), to: Math.min(a.to, b.to) }
  return both.to > both.from ? both : null
}
const length = (h: Hours | null) => (h ? h.to - h.from : 0)
const middle = (h: Hours) => (h.from + h.to) / 2

/** The same hours on the day that shares most with `yours`, or else lies nearest to it. */
function beside(yours: Hours, theirs: Hours): Hours {
  return [0, -DAY, DAY].map((by) => ({ from: theirs.from + by, to: theirs.to + by }))
    .sort((a, b) => length(overlap(yours, b)) - length(overlap(yours, a)) || Math.abs(middle(a) - middle(yours)) - Math.abs(middle(b) - middle(yours)))[0]
}

/** You and your teammates' usual hours: you first, then whoever starts earliest. `first`: the logins to keep when there are too many. */
export function teamHours(history: TeamHistory, viewer: string, first: string[], now: Date): TeamHours[] {
  const known = history.activity.flatMap(({ who, at }) => {
    const hours = usualHours(at, now)
    return hours ? [{ person: who, much: at.length, ...hours }] : []
  })
  const is = (login: string) => (x: { person: Person }) => x.person.login.toLowerCase() === login.toLowerCase()
  const you = known.find(is(viewer))
  const rank = (x: { person: Person }) => { const at = first.findIndex((l) => is(l)(x)); return at < 0 ? first.length : at }
  const mates = known.filter((x) => x !== you).sort((a, b) => rank(a) - rank(b) || b.much - a.much).slice(0, TEAMMATES_SHOWN)
    .map(({ person, from, to }): TeamHours => {
      const hours = you ? beside(you, { from, to }) : { from, to }
      return { person, ...hours, shared: you ? overlap(you, hours) : null }
    })
    .sort((a, b) => a.from - b.from || a.to - b.to || a.person.login.localeCompare(b.person.login))
  return you ? [{ person: you.person, from: you.from, to: you.to, shared: null }, ...mates] : mates
}

/** "09"; an hour of the next day or the one before by its own name, and midnight at the end of a day as 24. */
export const hourName = (h: number): string => String(h > 0 && h % DAY === 0 ? DAY : ((h % DAY) + DAY) % DAY).padStart(2, '0')
