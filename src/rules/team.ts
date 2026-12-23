import type { Person, TeamHistory, TeamOpenPull, TeamPull } from '../domain/types'

/** How far back the Team view counts. */
export const TEAM_WEEKS = 4

/** Reviews one person owes another now: asked by name, or another look at what changed since theirs. `ms`: the longest wait. */
export interface TeamWait { author: string; reviewer: string; kind: 'asked' | 'again'; count: number; ms: number }
/** Two people: the pull requests of `right` that `left` reviewed, those of `left` that `right` did, and what waits between them. */
export interface TeamPair { left: Person; right: Person; gave: number; got: number; waits: TeamWait[] }
export interface TeamMetrics {
  /** Reviews given, a pull request once per reviewer, and how many people gave or got one. */
  reviews: number; people: number
  /** Open pull requests that wait for a review: for whoever takes them, or for someone in particular. */
  waiting: { anyone: number; named: number }
  merged: number
  /** Of those merged, the ones another person reviewed or commented on. */
  together: number
  /** The rest, by who merged them: how many a bot and someone else did, and those their own author did, biggest first. */
  alone: { bot: number; other: number; author: TeamPull[] }
  /** You and each teammate, busiest first, with you on the left. */
  yours: TeamPair[]
  /** The other pairs, each once, under the busier of the two. */
  others: { person: Person; pairs: TeamPair[] }[]
}

const idOf = (login: string) => login.toLowerCase()
const total = (p: TeamPair) => p.gave + p.got
const longest = (p: TeamPair) => Math.max(0, ...p.waits.map((w) => w.ms))
const busiest = (a: TeamPair, b: TeamPair) => total(b) - total(a) || longest(b) - longest(a) || a.right.login.localeCompare(b.right.login)
const turned = (p: TeamPair): TeamPair => ({ ...p, left: p.right, right: p.left, gave: p.got, got: p.gave })

/** Whose review an open pull request waits for, and since when: those asked by name, then those whose last review its newest commits came after. */
function waitsOf(pull: TeamOpenPull): { who: Person; kind: TeamWait['kind']; at: string }[] {
  const asked = pull.asked.map(({ who, at }) => ({ who, kind: 'asked' as const, at }))
  const last = new Map<string, TeamPull['reviews'][number]>()
  for (const r of pull.reviews) {
    const before = last.get(idOf(r.by.login))
    if (!before || Date.parse(before.at) <= Date.parse(r.at)) last.set(idOf(r.by.login), r)
  }
  const { pushedAt } = pull
  if (pushedAt === null) return asked
  const again = [...last.values()]
    .filter((r) => r.state !== 'approved' && Date.parse(pushedAt) > Date.parse(r.at) && idOf(r.by.login) !== idOf(pull.author.login)
      && !asked.some((a) => idOf(a.who.login) === idOf(r.by.login)))
    .map((r) => ({ who: r.by, kind: 'again' as const, at: pushedAt }))
  return [...asked, ...again]
}

/** The pairs under whoever has most of them, until none is left. */
function grouped(pairs: TeamPair[]): TeamMetrics['others'] {
  const out: TeamMetrics['others'] = []
  let left = pairs
  while (left.length > 0) {
    const sums = new Map<string, { person: Person; sum: number }>()
    for (const p of left) {
      for (const person of [p.left, p.right]) {
        const one = sums.get(idOf(person.login)) ?? { person, sum: 0 }
        one.sum += total(p)
        sums.set(idOf(person.login), one)
      }
    }
    const { person } = [...sums.values()].sort((a, b) => b.sum - a.sum || a.person.login.localeCompare(b.person.login))[0]
    const has = (p: TeamPair) => idOf(p.left.login) === idOf(person.login) || idOf(p.right.login) === idOf(person.login)
    out.push({ person, pairs: left.filter(has).map((p) => (idOf(p.left.login) === idOf(person.login) ? p : turned(p))).sort(busiest) })
    left = left.filter((p) => !has(p))
  }
  return out
}

/** Who reviews whose pull requests in one repository, over the last four weeks, and what waits between them now. */
export function teamMetrics(history: TeamHistory, viewer: string, now: Date): TeamMetrics {
  const since = now.getTime() - TEAM_WEEKS * 7 * 86_400_000
  const pairs = new Map<string, TeamPair>()
  /** The pair of the two, with `reviewer` on the side it has. */
  const between = (reviewer: Person, author: Person) => {
    const key = [idOf(reviewer.login), idOf(author.login)].sort().join(' ')
    const pair = pairs.get(key) ?? { left: reviewer, right: author, gave: 0, got: 0, waits: [] }
    pairs.set(key, pair)
    return pair
  }
  const people = new Set<string>()
  let reviews = 0
  // One in both lists is as the open one has it.
  const pulls = [...new Map([...history.pulls, ...history.open].map((p) => [p.url, p])).values()]
  for (const pull of pulls) {
    const by = new Map(pull.reviews.filter((r) => Date.parse(r.at) >= since && idOf(r.by.login) !== idOf(pull.author.login)).map((r) => [idOf(r.by.login), r.by]))
    for (const reviewer of by.values()) {
      const pair = between(reviewer, pull.author)
      if (idOf(pair.left.login) === idOf(reviewer.login)) pair.gave += 1
      else pair.got += 1
      reviews += 1
      people.add(idOf(reviewer.login)).add(idOf(pull.author.login))
    }
  }

  const waiting = { anyone: 0, named: 0 }
  for (const pull of history.open) {
    if (pull.isDraft || pull.approved) continue
    const waits = waitsOf(pull)
    if (waits.length > 0) waiting.named += 1
    else if (!pull.reviews.some((r) => idOf(r.by.login) !== idOf(pull.author.login))) waiting.anyone += 1
    for (const { who, kind, at } of waits) {
      const pair = between(who, pull.author)
      const ms = Math.max(0, now.getTime() - Date.parse(at))
      const same = pair.waits.find((w) => w.kind === kind && idOf(w.reviewer) === idOf(who.login))
      if (same) Object.assign(same, { count: same.count + 1, ms: Math.max(same.ms, ms) })
      else pair.waits.push({ author: pull.author.login, reviewer: who.login, kind, count: 1, ms })
    }
  }
  for (const pair of pairs.values()) pair.waits.sort((a, b) => b.ms - a.ms)

  const isYou = (p: Person) => idOf(p.login) === idOf(viewer)
  const all = [...pairs.values()]
  const merged = pulls.filter((p) => p.mergedAt !== null && Date.parse(p.mergedAt) >= since)
  const alone = merged.filter((p) => !p.discussed)
  return {
    reviews, people: people.size, waiting, merged: merged.length, together: merged.filter((p) => p.discussed).length,
    alone: {
      bot: alone.filter((p) => p.mergedBy === 'bot').length, other: alone.filter((p) => p.mergedBy === 'other').length,
      author: alone.filter((p) => p.mergedBy === 'author').sort((a, b) => b.lines - a.lines || b.number - a.number),
    },
    yours: all.filter((p) => isYou(p.left) || isYou(p.right)).map((p) => (isYou(p.left) ? p : turned(p))).sort(busiest),
    others: grouped(all.filter((p) => !isYou(p.left) && !isYou(p.right))),
  }
}
