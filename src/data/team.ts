import type { Person, TeamHistory, TeamOpenPull, TeamPull, TeamReview } from '../domain/types'
import { TEAM_WEEKS } from '../rules/team'
import { instant, present, searchPages, uniqueByUrl, type Nodes, type Paging } from './history'
import { TEAM_OPEN_QUERY, TEAM_PULLS_QUERY } from './queries'

/** A page carries reviews and comments, so half of what a search may give; as far as GitHub's 1,000 results a search. */
const TEAM_PAGING: Paging = { first: 50, pages: 20 }
const TEAM_OPEN_PAGING: Paging = { first: 50, pages: 4 }
const WEEK = 7 * 86_400_000

interface RawActor { __typename?: string; login?: string; avatarUrl?: string }
interface RawTeamPull {
  url: string; number: number; title: string; mergedAt: string | null; author: RawActor | null
  reviews?: Nodes<{ state: string; submittedAt: string | null; author: RawActor | null }>; comments?: Nodes<{ author: RawActor | null }>
}
interface RawTeamOpen extends RawTeamPull {
  createdAt: string; isDraft?: boolean; reviewDecision?: string | null
  commits?: Nodes<{ commit: { committedDate: string } }>; reviewRequests?: Nodes<{ requestedReviewer: RawActor | null }>
  timelineItems?: Nodes<{ createdAt?: string; requestedReviewer?: RawActor | null }>
}

/** Someone with an account; null for a bot, a team and an account deleted since. */
function human(actor: RawActor | null | undefined): Person | null {
  if (!actor?.login || actor.__typename === 'Bot' || actor.login.endsWith('[bot]')) return null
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

/** One repository's reviews in the last four weeks, whoever gave them, and what is open now. A search a week, side by side. */
export async function fetchTeam(token: string, repo: string, now: Date, fetchImpl: typeof fetch = fetch): Promise<TeamHistory> {
  const since = now.getTime() - TEAM_WEEKS * WEEK
  const run = { failed: false }
  const ranges = Array.from({ length: TEAM_WEEKS }, (_, k) => {
    const from = since + k * WEEK
    // The last has no end: what changes while it is read counts too.
    return k === TEAM_WEEKS - 1 ? `>=${instant(from)}` : `${instant(from)}..${instant(from + WEEK - 1000)}`
  })
  const [weeks, open] = await Promise.all([
    Promise.all(ranges.map((range) => searchPages<RawTeamPull>(token, TEAM_PULLS_QUERY, `repo:${repo} is:pr updated:${range} sort:updated-desc`, TEAM_PAGING, run, fetchImpl))),
    searchPages<RawTeamOpen>(token, TEAM_OPEN_QUERY, `repo:${repo} is:pr is:open sort:updated-desc`, TEAM_OPEN_PAGING, run, fetchImpl),
  ])
  return {
    repo, since: new Date(since).toISOString(), fetchedAt: now.toISOString(),
    pulls: uniqueByUrl(weeks.flatMap((w) => w.nodes)).map(teamPull).filter((x) => x !== null),
    open: uniqueByUrl(open.nodes).map(teamOpen).filter((x) => x !== null),
    truncated: open.truncated || weeks.some((w) => w.truncated),
  }
}
