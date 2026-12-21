import type { HistoryIssue, HistoryPull, MetricsHistory, OpenPull, ReviewRequestRecord } from '../domain/types'
import { localMidnight, WEEKS } from '../rules/engineering'
import { addDays } from '../rules/time'
import { gql } from './graphql'
import { checks, closedReason, decision } from './normalize'
import { HISTORY_ISSUES_QUERY, HISTORY_MERGED_QUERY, HISTORY_OPEN_QUERY, HISTORY_REQUESTS_QUERY } from './queries'

/** How a search is read: `first` items a page, at most `pages` pages. A search with more is cut and marked truncated. */
interface Paging { first: number; pages: number }
/** Finished work, light to read (1 point a page): as far as GitHub's own limit of 1,000 results a search. */
export const FINISHED_PAGING: Paging = { first: 100, pages: 10 }
/** The request searches read heavy timelines, so their pages are smaller (13 points a page, not 51). */
export const REQUESTS_PAGING: Paging = { first: 25, pages: 4 }
export const OPEN_PAGING: Paging = { first: 50, pages: 2 }

interface SearchPage { search: { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (Record<string, any> | null)[] } }

/**
 * Reads one search to its end or its cap. `run` is shared by the searches of one load: the whole load fails with the
 * first of them, so once one has, the others ask for nothing more.
 */
async function searchPages(
  token: string, query: string, q: string, { first, pages }: Paging, run: { failed: boolean }, fetchImpl: typeof fetch,
): Promise<{ nodes: Record<string, any>[]; truncated: boolean }> {
  const nodes: Record<string, any>[] = []
  let read = 0
  let cursor: string | null = null
  for (let page = 1; ; page++) {
    const res: SearchPage = await gql<SearchPage>(token, query, { q, cursor, first }, fetchImpl)
      .catch((e: unknown) => { run.failed = true; throw e })
    read += res.search.nodes.length
    nodes.push(...res.search.nodes.filter((n): n is Record<string, any> => n != null))
    const { hasNextPage, endCursor } = res.search.pageInfo
    // At its 1,000 results GitHub may say there is no next page: how many it found tells.
    if (!hasNextPage || !endCursor) return { nodes, truncated: res.search.issueCount > read }
    if (page >= pages || run.failed) return { nodes, truncated: true }
    cursor = endCursor
  }
}

const sameLogin = (a: string | undefined | null, b: string) => a != null && a.toLowerCase() === b.toLowerCase()

/** A review counts as having looked at the pull request: a verdict, even one dismissed since, or a comment that says something (not a thread's reply alone). */
function counted(review: Record<string, any>): boolean {
  if (review.state === 'APPROVED' || review.state === 'CHANGES_REQUESTED' || review.state === 'DISMISSED') return true
  if (review.state !== 'COMMENTED') return false
  if (String(review.body ?? '').trim() !== '') return true
  return (review.comments?.nodes ?? []).some((c: any) => c && !c.replyTo)
}

/**
 * Walks a pull request's timeline in time order and measures each request for the viewer's review: from the request
 * to their first counted review. A request removed, or open when the pull request closed or merged, is dropped; one
 * still open is kept with no review. Requests to teams and to other people are not the viewer's.
 */
export function resolveRequests(pr: unknown, viewer: string): ReviewRequestRecord[] {
  const p = pr as Record<string, any>
  const events = ((p.timelineItems?.nodes ?? []) as (Record<string, any> | null)[])
    .filter((e): e is Record<string, any> => e != null)
    .map((e) => ({ e, at: (e.submittedAt ?? e.createdAt) as string | null }))
    .filter((x): x is { e: Record<string, any>; at: string } => x.at != null)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const base = {
    url: p.url as string, repo: p.repository?.nameWithOwner as string, number: p.number as number,
    title: p.title as string, author: (p.author?.login ?? 'ghost') as string,
  }
  const out: ReviewRequestRecord[] = []
  let open: string | null = null
  for (const { e, at } of events) {
    switch (e.__typename) {
      case 'ReviewRequestedEvent':
        if (sameLogin(e.requestedReviewer?.login, viewer) && open === null) open = at
        break
      case 'ReviewRequestRemovedEvent':
        if (sameLogin(e.requestedReviewer?.login, viewer)) open = null
        break
      case 'ClosedEvent': case 'MergedEvent':
        open = null
        break
      case 'PullRequestReview':
        if (open !== null && sameLogin(e.author?.login, viewer) && counted(e)) {
          out.push({ ...base, requestedAt: open, reviewedAt: at })
          open = null
        }
        break
    }
  }
  if (open !== null) out.push({ ...base, requestedAt: open, reviewedAt: null })
  return out
}

function openPull(n: Record<string, any>): OpenPull {
  const commit = (n.commits?.nodes ?? []).filter(Boolean).at(-1)?.commit
  return {
    url: n.url, repo: n.repository.nameWithOwner, number: n.number, title: n.title,
    createdAt: n.createdAt, updatedAt: n.updatedAt, additions: n.additions ?? 0, deletions: n.deletions ?? 0,
    isDraft: !!n.isDraft, checks: checks(commit?.statusCheckRollup?.state),
    reviewDecision: decision(n.reviewDecision ?? null),
    requestedReviewers: (n.reviewRequests?.nodes ?? [])
      .map((r: any) => r?.requestedReviewer?.login ?? r?.requestedReviewer?.name)
      .filter((x: unknown): x is string => typeof x === 'string'),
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

const uniqueByUrl = (nodes: Record<string, any>[]) => [...new Map(nodes.map((n) => [n.url as string, n])).values()]

/** The last weeks of finished work, review requests and open pull requests, for the Metrics page. `since` is YYYY-MM-DD. */
export async function fetchHistory(
  token: string, viewer: string, since: string, now: Date, fetchImpl: typeof fetch = fetch,
): Promise<MetricsHistory> {
  // GitHub reads a bare date as UTC midnight, the rules as local: from the day before, no first hours are missed east of
  // UTC, and the rules drop what is earlier. Latest activity first, so a cap cuts the oldest.
  const from = addDays(since, -1)
  const latest = 'sort:updated-desc'
  const run = { failed: false }
  const [weeks, issues, reviewed, requested, open] = await Promise.all([
    // A search a week: one busy week never pushes the others out of the results.
    Promise.all(weekRanges(since).map((range) =>
      searchPages(token, HISTORY_MERGED_QUERY, `is:pr author:@me is:merged merged:${range} ${latest}`, FINISHED_PAGING, run, fetchImpl))),
    searchPages(token, HISTORY_ISSUES_QUERY, `is:issue assignee:@me is:closed closed:>=${from} ${latest}`, FINISHED_PAGING, run, fetchImpl),
    searchPages(token, HISTORY_REQUESTS_QUERY, `is:pr reviewed-by:@me -author:@me updated:>=${from} ${latest}`, REQUESTS_PAGING, run, fetchImpl),
    searchPages(token, HISTORY_REQUESTS_QUERY, `is:pr is:open user-review-requested:@me -author:@me ${latest}`, REQUESTS_PAGING, run, fetchImpl),
    searchPages(token, HISTORY_OPEN_QUERY, `is:pr author:@me is:open ${latest}`, OPEN_PAGING, run, fetchImpl),
  ])

  return {
    since, fetchedAt: now.toISOString(),
    merged: uniqueByUrl(weeks.flatMap((w) => w.nodes)).map((n): HistoryPull => ({
      url: n.url, repo: n.repository.nameWithOwner, number: n.number, title: n.title, createdAt: n.createdAt, mergedAt: n.mergedAt,
    })),
    closedIssues: uniqueByUrl(issues.nodes).map((n): HistoryIssue => ({
      url: n.url, closedAt: n.closedAt, closedReason: closedReason('CLOSED', n.stateReason ?? null),
      pullUrls: (n.closedByPullRequestsReferences?.nodes ?? []).filter(Boolean).map((r: any) => r.url),
    })),
    requests: uniqueByUrl([...reviewed.nodes, ...requested.nodes]).flatMap((n) => resolveRequests(n, viewer)),
    openPulls: uniqueByUrl(open.nodes).map(openPull),
    truncated: { merged: weeks.some((w) => w.truncated), issues: issues.truncated, requests: reviewed.truncated || requested.truncated, open: open.truncated },
  }
}
