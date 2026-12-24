import type { HistoryIssue, HistoryPull, MetricsHistory, OpenPull, ReviewRequestRecord } from '../domain/types'
import { localMidnight, TEAM, WEEKS } from '../rules/engineering'
import { addDays } from '../rules/time'
import { GithubError, gql, RateLimitError, TokenScopeError } from './graphql'
import { checks, closedReason, decision } from './normalize'
import {
  HISTORY_ISSUES_QUERY, HISTORY_MERGED_QUERY, HISTORY_OPEN_NO_TEAMS_QUERY, HISTORY_OPEN_QUERY, HISTORY_REQUESTS_NO_TEAMS_QUERY, HISTORY_REQUESTS_QUERY,
  HISTORY_WAITING_NO_TEAMS_QUERY, HISTORY_WAITING_QUERY, ORG_TEAMS_QUERY, VIEWER_TEAMS_QUERY,
} from './queries'
import { tracker, type HistoryPart, type Landed, type ReadProgress } from './reads'

/** How a search is read: `first` items a page, at most `pages` pages. A search with more is cut and marked truncated. */
interface Paging { first: number; pages: number }
/** Finished work, light to read (1 point a page): as far as GitHub's own limit of 1,000 results a search. */
export const FINISHED_PAGING: Paging = { first: 100, pages: 10 }
/** What you reviewed comes with heavy timelines, so its pages are smaller (13 points a page, not 51). */
export const REQUESTS_PAGING: Paging = { first: 25, pages: 4 }
/** What waits for you is light, and for someone on many teams long. */
export const WAITING_PAGING: Paging = { first: 100, pages: 5 }
export const OPEN_PAGING: Paging = { first: 50, pages: 2 }

// The response shapes of the history queries in queries.ts, as far as they are read here.
type Nodes<T> = { nodes?: (T | null)[] | null } | null
/** `slug` or `name` for a team, `login` for anyone else; none for a team GitHub will not name. */
type RawReviewer = { __typename?: string; login?: string; slug?: string; name?: string } | null
interface RawEvent {
  __typename: string; createdAt?: string; requestedReviewer?: RawReviewer
  submittedAt?: string | null; state?: string; body?: string | null; author?: { login: string } | null
  comments?: Nodes<{ replyTo: { id: string } | null }>
}
interface RawPull { url: string; number: number; title: string; createdAt: string; repository: { nameWithOwner: string } }
interface RawMerged extends RawPull { mergedAt: string }
interface RawIssue { url: string; closedAt: string; stateReason?: string | null; closedByPullRequestsReferences?: Nodes<{ url: string }> }
interface RawAsked extends RawPull {
  author?: { login: string } | null; timelineItems?: Nodes<RawEvent>
  reviewRequests?: Nodes<{ requestedReviewer?: RawReviewer }> & { pageInfo?: { hasNextPage: boolean } }
}
interface RawOpen extends RawPull {
  additions?: number; deletions?: number; isDraft?: boolean; reviewDecision?: string | null
  commits?: Nodes<{ commit: { statusCheckRollup: { state: string } | null } }>
  reviewRequests?: Nodes<{ requestedReviewer?: RawReviewer }>
}
const present = <T>(list: Nodes<T> | undefined): T[] => (list?.nodes ?? []).filter((n): n is T => n != null)

interface SearchPage<N> { search: { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (N | null)[] } }

/**
 * Reads one search to its end or its cap. `run` is shared by the searches of one load: the whole load fails with the
 * first of them, so once one has, the others ask for nothing more. A token that may not read what `query` asks of teams
 * reads the rest of the search with `noTeams`. `landed` hears of every page.
 */
async function searchPages<N>(
  token: string, query: string, q: string, { first, pages }: Paging, run: { failed: boolean }, fetchImpl: typeof fetch, noTeams?: string, landed?: Landed,
): Promise<{ nodes: N[]; truncated: boolean }> {
  const nodes: N[] = []
  let read = 0
  let cursor: string | null = null
  for (let page = 1; ; page++) {
    const ask = () => gql<SearchPage<N>>(token, query, { q, cursor, first }, fetchImpl)
    const res: SearchPage<N> = await ask()
      .catch((e: unknown) => {
        if (!(e instanceof TokenScopeError) || !noTeams || query === noTeams) throw e
        query = noTeams
        return ask()
      })
      .catch((e: unknown) => { run.failed = true; throw e })
    read += res.search.nodes.length
    nodes.push(...present(res.search))
    const { hasNextPage, endCursor } = res.search.pageInfo
    landed?.(hasNextPage && endCursor !== null && page < pages && !run.failed)
    // At its 1,000 results GitHub may say there is no next page: how many it found tells.
    if (!hasNextPage || !endCursor) return { nodes, truncated: res.search.issueCount > read }
    if (page >= pages || run.failed) return { nodes, truncated: true }
    cursor = endCursor
  }
}

const sameLogin = (a: string | undefined | null, b: string) => a != null && a.toLowerCase() === b.toLowerCase()

/** A review counts as having looked at the pull request: a verdict, even one dismissed since, or a comment that says something (not a thread's reply alone). */
function counted(review: RawEvent): boolean {
  if (review.state === 'APPROVED' || review.state === 'CHANGES_REQUESTED' || review.state === 'DISMISSED') return true
  if (review.state !== 'COMMENTED') return false
  if (String(review.body ?? '').trim() !== '') return true
  return present(review.comments).some((c) => !c.replyTo)
}

/** Your teams, as lower-case `org/slug` (a slug alone repeats between organisations); null when they could not be read. */
export type Teams = Set<string> | null

interface TeamList { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ({ slug: string } | null)[] | null }
interface OrgPage { pageInfo: TeamList['pageInfo']; nodes: ({ login: string; teams: TeamList | null } | null)[] | null }

/** GitHub keeps back some of your teams, and would again: an organisation behind SAML, say. */
class Withheld extends Error {}
const isWithheld = (e: unknown) => (
  e instanceof Withheld || e instanceof TokenScopeError || (e instanceof GithubError && (e.status === 403 || /\bSAML\b|\bSSO\b/i.test(e.message))))

/** What there is, or, where GitHub gives null for it, withheld. */
function given<T>(value: T | null | undefined): T {
  if (value == null) throw new Withheld()
  return value
}

/** The teams you are on, in every organisation. */
async function readTeams(token: string, login: string, fetchImpl: typeof fetch): Promise<Set<string>> {
  const out = new Set<string>()
  let page: string | null = null
  do {
    const { viewer }: { viewer: { organizations: OrgPage } } = await gql(token, VIEWER_TEAMS_QUERY, { login, cursor: page }, fetchImpl)
    for (const node of given(viewer.organizations.nodes)) {
      const org = given(node)
      let teams = given(org.teams)
      for (;;) {
        for (const team of given(teams.nodes)) out.add(`${org.login}/${given(team).slug}`.toLowerCase())
        if (!teams.pageInfo.hasNextPage) break
        const more: { organization: { teams: TeamList | null } | null } = await gql(token, ORG_TEAMS_QUERY, { org: org.login, login, cursor: teams.pageInfo.endCursor }, fetchImpl)
        teams = given(given(more.organization).teams)
      }
    }
    page = viewer.organizations.pageInfo.hasNextPage ? viewer.organizations.pageInfo.endCursor : null
  } while (page !== null)
  return out
}

/**
 * Your teams, all unknown when any is withheld: half a list would drop requests. What failed for the moment is read once
 * more, not past a rate limit, which asks to wait.
 */
async function yourTeams(token: string, login: string, fetchImpl: typeof fetch): Promise<Teams> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await readTeams(token, login, fetchImpl)
    } catch (e) {
      if (isWithheld(e) || tries === 2 || e instanceof RateLimitError) return null
    }
  }
}

/** Who a request asks: `me` for the viewer, a team as `org/slug` (a team belongs to the organisation that owns the repository) or, unnamed, as `team`, null for anyone else. */
function askedOf(reviewer: RawReviewer | undefined, repo: string, viewer: string): string | null {
  if (sameLogin(reviewer?.login, viewer)) return ME
  if (reviewer?.slug) return `${repo.split('/')[0]}/${reviewer.slug}`
  return reviewer?.__typename === 'Team' ? TEAM : null
}
const ME = 'me'
const isMine = (team: string, teams: Teams) => teams === null || teams.has(team.toLowerCase())

const requestBase = (p: RawAsked) => ({
  url: p.url, repo: p.repository.nameWithOwner, number: p.number, title: p.title, author: p.author?.login ?? 'ghost',
})
const byWhom = (asked: string[]) => (asked.includes(ME) ? { byName: true, teams: [] } : { byName: false, teams: [...new Set(asked)] })
const timeline = (p: RawAsked) => present(p.timelineItems)
  .map((e) => ({ e, at: e.submittedAt ?? e.createdAt }))
  .filter((x): x is { e: RawEvent; at: string } => x.at != null)
  .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))

/** Requests still open, in the order made. */
interface Ask { who: string; at: string }
/** Teams GitHub does not name cannot be told apart: each is a request of its own, and one taken off is the last of them. */
function takeOff(asks: Ask[], who: string): Ask[] {
  const last = asks.map((a) => a.who).lastIndexOf(TEAM)
  return who === TEAM ? asks.filter((_, n) => n !== last) : asks.filter((a) => a.who !== who)
}

/** When the viewer last looked at a pull request, in ms; 0 for never. */
const lastReview = (pr: RawAsked, viewer: string) => Math.max(0, ...timeline(pr)
  .filter(({ e }) => e.__typename === 'PullRequestReview' && sameLogin(e.author?.login, viewer) && counted(e)).map(({ at }) => Date.parse(at)))

/**
 * Walks a pull request's timeline in time order and measures each request the viewer answered: from the earliest request
 * still open, to them or to a team of theirs, to their first counted review; a request after that starts again. One
 * taken off, or open when the pull request closed or merged, is dropped. One still open is left to the search for what waits.
 */
export function resolveRequests(pr: unknown, viewer: string, teams: Teams = new Set()): ReviewRequestRecord[] {
  const p = pr as RawAsked
  const base = requestBase(p)
  const out: ReviewRequestRecord[] = []
  let open: Ask[] = []
  for (const { e, at } of timeline(p)) {
    switch (e.__typename) {
      case 'ReviewRequestedEvent': {
        const who = askedOf(e.requestedReviewer, base.repo, viewer)
        if (who !== null && (who === TEAM || !open.some((a) => a.who === who)) && (who === ME || isMine(who, teams))) open.push({ who, at })
        break
      }
      case 'ReviewRequestRemovedEvent': {
        const who = askedOf(e.requestedReviewer, base.repo, viewer)
        if (who !== null) open = takeOff(open, who)
        break
      }
      case 'ClosedEvent': case 'MergedEvent':
        open = []
        break
      case 'PullRequestReview':
        if (open.length > 0 && sameLogin(e.author?.login, viewer) && counted(e)) {
          out.push({ ...base, requestedAt: open[0].at, reviewedAt: at, ...byWhom(open.map((a) => a.who)) })
          open = []
        }
        break
    }
  }
  return out
}

/**
 * The request an open pull request makes of the viewer now. Asked by name, since the latest time they were; otherwise
 * through each of their teams asked now, since the earliest of those teams' latest requests; since it was opened when the
 * timeline does not say. GitHub's search returned it, so it does ask them: when none of the teams asked is known as
 * theirs (one nested above it was, say), the teams asked stand. A list of reviewers cut short is filled up from the
 * timeline, and then only what is theirs counts: another team may just be the one that shows.
 *
 * Requests up to `reviewed`, the viewer's last counted review, are answered: null when no later one is known.
 */
export function waitingRequest(pr: unknown, viewer: string, teams: Teams, reviewed = 0): ReviewRequestRecord | null {
  const p = pr as RawAsked
  const base = requestBase(p)
  /** Who was asked, when last, and not taken off again. */
  let open: Ask[] = []
  for (const { e, at } of timeline(p)) {
    const who = askedOf(e.requestedReviewer, base.repo, viewer)
    if (who === null) continue
    if (e.__typename === 'ReviewRequestRemovedEvent' || who !== TEAM) open = takeOff(open, who)
    if (e.__typename !== 'ReviewRequestRemovedEvent') open.push({ who, at })
  }
  open = open.filter((a) => Date.parse(a.at) > reviewed)
  const cut = p.reviewRequests?.pageInfo?.hasNextPage === true
  const listed = present(p.reviewRequests)
    .map((r) => askedOf(r.requestedReviewer, base.repo, viewer)).filter((who) => who !== null)
  const asked = cut ? [...listed, ...open.map((a) => a.who)] : listed
  const mine = asked.filter((who) => who !== ME && isMine(who, teams))
  const theirs = asked.includes(ME) || mine.length > 0 ? [] : cut || asked.length === 0 ? [TEAM] : asked
  const by = byWhom(asked.includes(ME) ? asked : [...mine, ...theirs])
  // Of the unnamed, the latest as many as are listed: an older one was answered or is not told of.
  const unnamed = listed.filter((who) => who === TEAM).length
  const known = open.filter((a, n) => a.who !== TEAM || cut || unnamed === 0 || open.slice(n).filter((b) => b.who === TEAM).length <= unnamed)
  const earliest = (whom: string[]) => known.filter((a) => whom.includes(a.who)).map((a) => a.at)
    .reduce<string | null>((a, b) => (a !== null && Date.parse(a) <= Date.parse(b) ? a : b), null)
  // Asked by name before the review and through a team since, it is the team's request that waits.
  const since = earliest(by.byName ? [ME] : by.teams) ?? (reviewed > 0 ? earliest(mine) : null)
  if (since === null && reviewed > 0) return null
  return { ...base, requestedAt: since ?? p.createdAt, reviewedAt: null, ...by }
}

function openPull(n: RawOpen): OpenPull {
  const commit = present(n.commits).pop()?.commit
  return {
    url: n.url, repo: n.repository.nameWithOwner, number: n.number, title: n.title,
    createdAt: n.createdAt, additions: n.additions ?? 0, deletions: n.deletions ?? 0,
    isDraft: !!n.isDraft, checks: checks(commit?.statusCheckRollup?.state),
    reviewDecision: decision(n.reviewDecision ?? null),
    requestedReviewers: present(n.reviewRequests).map(({ requestedReviewer: r }) => r?.login ?? r?.name ?? (r?.__typename === 'Team' ? 'a team' : null))
      .filter((x) => x !== null),
  }
}

/** An instant as GitHub's search takes it: UTC, to the second. */
const instant = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')

/**
 * Each of the weeks from `since` as a search range: its local first midnight to the last second before the next week's,
 * so every merge (GitHub keeps whole seconds) falls in exactly one.
 */
export function weekRanges(since: string): string[] {
  return Array.from({ length: WEEKS }, (_, k) => {
    const [from, next] = [k, k + 1].map((n) => localMidnight(addDays(since, 7 * n)))
    return `${instant(from)}..${instant(next - 1000)}`
  })
}

const uniqueByUrl = <N extends { url: string }>(nodes: N[]) => [...new Map(nodes.map((n) => [n.url, n])).values()]

/**
 * The last weeks of finished work, review requests and open pull requests, for the Metrics page. `since` is YYYY-MM-DD.
 * `land` is handed each part once it is read in full, before the rest is.
 */
export async function fetchHistory(
  token: string, viewer: string, since: string, now: Date, fetchImpl: typeof fetch = fetch, tell?: (p: ReadProgress) => void, land?: (p: HistoryPart) => void,
): Promise<MetricsHistory> {
  // GitHub reads a bare date as UTC midnight, the rules as local: from the day before, no first hours are missed east of
  // UTC, and the rules drop what is earlier. Latest activity first, so a cap cuts the oldest.
  const from = addDays(since, -1)
  const latest = 'sort:updated-desc'
  const run = { failed: false }
  const ranges = weekRanges(since)
  const landed = tracker([...ranges.map(() => 'merged' as const), 'issues', 'reviews', 'waiting', 'open', 'teams'], tell)
  /** Hands a part over, unless a search has failed: those still on their way were then cut short. */
  const handOver = <P extends HistoryPart>(part: P): P => {
    if (!run.failed) land?.(part)
    return part
  }

  const finished = async () => {
    const [weeks, issues] = await Promise.all([
      // A search a week: one busy week never pushes the others out of the results.
      Promise.all(ranges.map((range) =>
        searchPages<RawMerged>(token, HISTORY_MERGED_QUERY, `is:pr author:@me is:merged merged:${range} ${latest}`, FINISHED_PAGING, run, fetchImpl, undefined, landed('merged')))),
      searchPages<RawIssue>(token, HISTORY_ISSUES_QUERY, `is:issue assignee:@me is:closed closed:>=${from} ${latest}`, FINISHED_PAGING, run, fetchImpl, undefined, landed('issues')),
    ])
    return handOver({
      lists: {
        merged: uniqueByUrl(weeks.flatMap((w) => w.nodes)).map((n): HistoryPull => ({
          url: n.url, repo: n.repository.nameWithOwner, number: n.number, title: n.title, createdAt: n.createdAt, mergedAt: n.mergedAt,
        })),
        closedIssues: uniqueByUrl(issues.nodes).map((n): HistoryIssue => ({
          url: n.url, closedAt: n.closedAt, closedReason: closedReason('CLOSED', n.stateReason ?? null),
          pullUrls: present(n.closedByPullRequestsReferences).map((r) => r.url),
        })),
      },
      truncated: { merged: weeks.some((w) => w.truncated), issues: issues.truncated },
    })
  }

  const reviews = async () => {
    const [reviewed, waiting, teams] = await Promise.all([
      searchPages<RawAsked>(token, HISTORY_REQUESTS_QUERY, `is:pr reviewed-by:@me -author:@me updated:>=${from} ${latest}`, REQUESTS_PAGING, run, fetchImpl, HISTORY_REQUESTS_NO_TEAMS_QUERY, landed('reviews')),
      // To you or to a team of yours: code owners are asked as teams.
      searchPages<RawAsked>(token, HISTORY_WAITING_QUERY, `is:pr is:open review-requested:@me -author:@me ${latest}`, WAITING_PAGING, run, fetchImpl, HISTORY_WAITING_NO_TEAMS_QUERY, landed('waiting')),
      yourTeams(token, viewer, fetchImpl).then((read) => { landed('teams')(false); return read }),
    ])
    const answered = uniqueByUrl(reviewed.nodes).flatMap((n) => resolveRequests(n, viewer, teams))
    // One you reviewed may still be listed as waiting: it is the same request unless it was made again since. That holds for
    // a request that is not known as yours too, so the review itself is asked, not what it answered.
    const lastLook = new Map(uniqueByUrl(reviewed.nodes).map((n) => [n.url, lastReview(n, viewer)]))
    const unanswered = uniqueByUrl(waiting.nodes).map((n) => waitingRequest(n, viewer, teams, lastLook.get(n.url)))
      .filter((r) => r !== null)
    return handOver({ lists: { requests: [...answered, ...unanswered] }, truncated: { requests: reviewed.truncated, waiting: waiting.truncated } })
  }

  const open = async () => {
    const { nodes, truncated } = await searchPages<RawOpen>(token, HISTORY_OPEN_QUERY, `is:pr author:@me is:open ${latest}`, OPEN_PAGING, run, fetchImpl, HISTORY_OPEN_NO_TEAMS_QUERY, landed('open'))
    return handOver({ lists: { openPulls: uniqueByUrl(nodes).map(openPull) }, truncated: { open: truncated } })
  }

  const [f, r, o] = await Promise.all([finished(), reviews(), open()])
  return { since, fetchedAt: now.toISOString(), ...f.lists, ...r.lists, ...o.lists, truncated: { ...f.truncated, ...r.truncated, ...o.truncated } }
}
