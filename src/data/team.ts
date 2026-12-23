import type { Person, TeamHistory, TeamOpenPull, TeamPull, TeamReview } from '../domain/types'
import { TEAM_WEEKS } from '../rules/team'
import { instant, present, searchPages, uniqueByUrl, type Nodes, type Paging } from './history'
import { TEAM_OPEN_QUERY, TEAM_PULLS_QUERY } from './queries'
import { tracker, type ReadProgress } from './reads'

/** A page carries reviews and comments, so half of what a search may give; as far as GitHub's 1,000 results a search. */
const TEAM_PAGING: Paging = { first: 50, pages: 20 }
const TEAM_OPEN_PAGING: Paging = { first: 50, pages: 4 }
const WEEK = 7 * 86_400_000
/** Pages of one search come one after another, so the weeks are read in halves, side by side: a busy week no longer holds up all. */
const HALF = WEEK / 2
const HALVES = TEAM_WEEKS * 2

interface RawActor { __typename?: string; login?: string; avatarUrl?: string }
interface RawTeamPull {
  additions?: number; deletions?: number; mergedBy?: RawActor | null
  url: string; number: number; title: string; createdAt?: string; mergedAt: string | null; author: RawActor | null
  commits?: Nodes<{ commit: { authoredDate?: string; committedDate: string; author?: { user: RawActor | null } | null } }>
  reviews?: Nodes<{ state: string; submittedAt: string | null; author: RawActor | null }>; comments?: Nodes<{ createdAt?: string; author: RawActor | null }>
}
interface RawTeamOpen extends RawTeamPull {
  createdAt: string; isDraft?: boolean; reviewDecision?: string | null
  reviewRequests?: Nodes<{ requestedReviewer: RawActor | null }>
  timelineItems?: Nodes<{ createdAt?: string; requestedReviewer?: RawActor | null }>
}

const isBot = (actor: RawActor | null | undefined) => actor?.__typename === 'Bot' || !!actor?.login?.endsWith('[bot]')
/** Someone with an account; null for a bot, a team and an account deleted since. */
function human(actor: RawActor | null | undefined): Person | null {
  if (!actor?.login || isBot(actor)) return null
  return { login: actor.login, avatarUrl: actor.avatarUrl ?? '' }
}

const STATES: Record<string, TeamReview['state']> = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', COMMENTED: 'commented', DISMISSED: 'dismissed' }

/** As the Team view keeps it; null when its author is no person. */
function teamPull(n: RawTeamPull): TeamPull | null {
  const author = human(n.author)
  if (!author) return null
  const reviews = present(n.reviews).flatMap((r): TeamReview[] => {
    const by = human(r.author)
    return by && r.submittedAt && r.state in STATES ? [{ by, at: r.submittedAt, state: STATES[r.state] }] : []
  })
  const others = [...reviews.map((r) => r.by), ...present(n.comments).map((c) => human(c.author))]
  return {
    url: n.url, number: n.number, title: n.title, author, mergedAt: n.mergedAt, reviews,
    discussed: others.some((who) => who !== null && who.login !== author.login),
    mergedBy: isBot(n.mergedBy) ? 'bot' : n.mergedBy?.login === author.login ? 'author' : 'other', lines: (n.additions ?? 0) + (n.deletions ?? 0),
  }
}

function teamOpen(n: RawTeamOpen): TeamOpenPull | null {
  const pull = teamPull(n)
  if (!pull) return null
  const askedAt = (login: string) => present(n.timelineItems).filter((e) => e.requestedReviewer?.login === login).map((e) => e.createdAt ?? '').sort().pop()
  return {
    ...pull, isDraft: !!n.isDraft, approved: n.reviewDecision === 'APPROVED',
    pushedAt: present(n.commits).pop()?.commit.committedDate ?? null,
    asked: present(n.reviewRequests).map((r) => human(r.requestedReviewer)).filter((who) => who !== null)
      .map((who) => ({ who, at: askedAt(who.login) || n.createdAt })),
  }
}

/** When each person did something on these pull requests, by the time it was written, so a rebase moves nothing. */
function activityOf(nodes: RawTeamPull[]): TeamHistory['activity'] {
  const byPerson = new Map<string, { who: Person; at: Set<string> }>()
  const add = (actor: RawActor | null | undefined, at: string | null | undefined) => {
    const who = human(actor)
    if (!who || !at) return
    const one = byPerson.get(who.login) ?? { who, at: new Set<string>() }
    byPerson.set(who.login, one)
    one.at.add(at)
  }
  for (const n of nodes) {
    add(n.author, n.createdAt)
    for (const { commit } of present(n.commits)) add(commit.author?.user, commit.authoredDate)
    for (const r of present(n.reviews)) add(r.author, r.submittedAt)
    for (const c of present(n.comments)) add(c.author, c.createdAt)
  }
  return [...byPerson.values()].map(({ who, at }) => ({ who, at: [...at].sort() }))
}

/** One repository's reviews in the last four weeks, whoever gave them, and what is open now. A search for each half week, side by side. */
export async function fetchTeam(token: string, repo: string, now: Date, fetchImpl: typeof fetch = fetch, tell?: (p: ReadProgress) => void): Promise<TeamHistory> {
  const since = now.getTime() - TEAM_WEEKS * WEEK
  const run = { failed: false }
  const ranges = Array.from({ length: HALVES }, (_, k) => {
    const from = since + k * HALF
    // The last has no end: what changes while it is read counts too.
    return k === HALVES - 1 ? `>=${instant(from)}` : `${instant(from)}..${instant(from + HALF - 1000)}`
  })
  const landed = tracker([...ranges.map(() => 'team' as const), 'open'], tell)
  const [halves, open] = await Promise.all([
    Promise.all(ranges.map((range) => searchPages<RawTeamPull>(token, TEAM_PULLS_QUERY, `repo:${repo} is:pr updated:${range} sort:updated-desc`, TEAM_PAGING, run, fetchImpl, undefined, landed('team')))),
    searchPages<RawTeamOpen>(token, TEAM_OPEN_QUERY, `repo:${repo} is:pr is:open sort:updated-desc`, TEAM_OPEN_PAGING, run, fetchImpl, undefined, (_, more) => landed('open')(0, more)),
  ])
  const recent = uniqueByUrl(halves.flatMap((w) => w.nodes))
  const opened = uniqueByUrl(open.nodes)
  return {
    repo, since: new Date(since).toISOString(), fetchedAt: now.toISOString(),
    pulls: recent.map(teamPull).filter((x) => x !== null),
    open: opened.map(teamOpen).filter((x) => x !== null),
    activity: activityOf(uniqueByUrl<RawTeamPull>([...recent, ...opened])),
    truncated: open.truncated || halves.some((w) => w.truncated),
  }
}
