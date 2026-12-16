import type { MineReason, MineSettings, ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
import { dedupItems } from '../rules/board'
import { gql } from './graphql'
import { normalizeIssues, normalizeProject, normalizeReviews } from './normalize'
import {
  PARENTS_QUERY, PROJECT_QUERY, REVIEWED_SEARCH_QUERY, SEARCH_QUERY, SUB_ISSUES_PAGE_QUERY, VIEWER_QUERY,
} from './queries'

/** Project metadata (fields, options, iterations) changes rarely: it is kept in memory this long. */
export const PROJECT_CACHE_MS = 30 * 60_000
const projectCache = new Map<string, { meta: ProjectMeta; at: number }>()

/** Forgets the kept project metadata (on sign-out, so another account fetches its own). */
export function clearProjectCache(): void {
  projectCache.clear()
}

async function projectMeta(token: string, id: string, fetchImpl: typeof fetch): Promise<ProjectMeta> {
  const kept = projectCache.get(id)
  if (kept && Date.now() - kept.at < PROJECT_CACHE_MS) return kept.meta
  const meta = normalizeProject(await gql(token, PROJECT_QUERY, { id }, fetchImpl))
  projectCache.set(id, { meta, at: Date.now() })
  return meta
}

type SearchKind = MineReason | 'requested' | 'reviewed'
interface Search { q: string; kind: SearchKind }

// My own pull requests always count. Closed searches are bounded by the done
// window, so the history behind it is never paged through.
function searchPlan(mine: MineSettings, doneSince: string): Search[] {
  const closed = `closed:>=${doneSince}`
  const plan: Search[] = []
  if (mine.assigned) {
    plan.push({ q: 'is:open assignee:@me', kind: 'assigned' }, { q: `is:closed assignee:@me ${closed}`, kind: 'assigned' })
  }
  plan.push(
    { q: 'author:@me is:pr is:open', kind: 'created' },
    { q: `author:@me is:pr is:closed ${closed}`, kind: 'created' },
  )
  if (mine.created) {
    plan.push({ q: 'author:@me is:issue is:open', kind: 'created' }, { q: `author:@me is:issue is:closed ${closed}`, kind: 'created' })
  }
  if (mine.mentions) plan.push({ q: 'mentions:@me is:open', kind: 'mentioned' })
  if (mine.reviews) {
    plan.push(
      // Direct requests only, unless requests to my teams are wanted too.
      { q: `is:pr is:open ${mine.teamReviews ? 'review-requested' : 'user-review-requested'}:@me`, kind: 'requested' },
      { q: `is:pr reviewed-by:@me updated:>=${doneSince}`, kind: 'reviewed' },
    )
  }
  return plan
}

export function buildSearchQueries(mine: MineSettings, doneSince: string): string[] {
  return searchPlan(mine, doneSince).map((s) => s.q)
}

interface SearchPage { search: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: unknown[] } }

async function searchAll(
  token: string, q: string, query: string, viewer: string, fetchImpl: typeof fetch,
): Promise<{ search: { nodes: unknown[] } }> {
  const nodes: unknown[] = []
  let cursor: string | null = null
  for (;;) {
    const page: SearchPage = await gql<SearchPage>(token, query, { q, cursor, viewer }, fetchImpl)
    nodes.push(...page.search.nodes)
    if (!page.search.pageInfo.hasNextPage || !page.search.pageInfo.endCursor) break
    cursor = page.search.pageInfo.endCursor
  }
  return { search: { nodes } }
}

interface SubIssuePage { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: unknown[] }
interface LightIssue {
  __typename: 'Issue'; id: string
  subIssuesSummary?: { total: number }; parent?: { id: string } | null
  subIssues?: SubIssuePage
}
interface ParentNode { id: string; subIssuesSummary?: { total: number }; subIssues?: SubIssuePage }
const PARENT_BATCH = 20

/** Fetches the rest of a parent's sub-issues, page by page, until complete. */
async function completeSubIssues(token: string, parent: ParentNode, fetchImpl: typeof fetch): Promise<void> {
  const list = parent.subIssues
  if (!list) return
  let { hasNextPage, endCursor } = list.pageInfo
  while (hasNextPage && endCursor) {
    const page = await gql<{ node: { subIssues: SubIssuePage } | null }>(
      token, SUB_ISSUES_PAGE_QUERY, { id: parent.id, cursor: endCursor }, fetchImpl,
    )
    if (!page.node) break
    list.nodes.push(...page.node.subIssues.nodes)
    ;({ hasNextPage, endCursor } = page.node.subIssues.pageInfo)
  }
}

/**
 * Gives each searched issue its complete sub-issue list and its parent in full
 * (with that parent's sub-issues), the shape normalizeIssues reads. A parent
 * the token cannot see comes back null (gql accepts NOT_FOUND and FORBIDDEN as
 * partial data) and is skipped: the issue then has no parent.
 */
async function hydrateParents(
  token: string, searches: { search: { nodes: unknown[] } }[], fetchImpl: typeof fetch,
): Promise<void> {
  const issues = searches.flatMap((r) => r.search.nodes)
    .filter((n): n is LightIssue => (n as LightIssue | null)?.__typename === 'Issue')
  const ids = new Set<string>()
  for (const issue of issues) {
    if ((issue.subIssuesSummary?.total ?? 0) > 0) ids.add(issue.id)
    if (issue.parent) ids.add(issue.parent.id)
  }
  const batches: string[][] = []
  const list = [...ids]
  for (let i = 0; i < list.length; i += PARENT_BATCH) batches.push(list.slice(i, i + PARENT_BATCH))
  const pages = await Promise.all(
    batches.map((b) => gql<{ nodes: (ParentNode | null)[] }>(token, PARENTS_QUERY, { ids: b }, fetchImpl)),
  )
  const parents = new Map(pages.flatMap((p) => p.nodes).filter((n) => n !== null).map((n) => [n.id, n]))
  await Promise.all([...parents.values()].map((p) => completeSubIssues(token, p, fetchImpl)))
  for (const issue of issues) {
    const own = parents.get(issue.id)
    if (own) {
      issue.subIssues = own.subIssues
      issue.subIssuesSummary = own.subIssuesSummary
    }
    if (issue.parent) issue.parent = parents.get(issue.parent.id) ?? null
  }
}

export async function fetchMine(
  token: string, mine: MineSettings, doneSince: string, fetchImpl: typeof fetch = fetch,
): Promise<{
  viewer: string; viewerName: string | null; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]
}> {
  const { viewer: { login: viewer, name } } = await gql<{ viewer: { login: string; name: string | null } }>(
    token, VIEWER_QUERY, {}, fetchImpl,
  )

  const plan = searchPlan(mine, doneSince)
  const results = await Promise.all(plan.map((s) =>
    searchAll(token, s.q, s.kind === 'reviewed' ? REVIEWED_SEARCH_QUERY : SEARCH_QUERY, viewer, fetchImpl)))
  await hydrateParents(token, results, fetchImpl)

  const items: WorkItem[] = []
  let requested: unknown = null
  let reviewed: unknown = null
  plan.forEach((s, i) => {
    if (s.kind === 'requested') requested = results[i]
    else if (s.kind === 'reviewed') reviewed = results[i]
    else items.push(...normalizeIssues(results[i], s.kind))
  })
  const merged = dedupItems(items)
  const reviews = normalizeReviews({ requested, reviewed }, viewer)

  // Each project a card can show, fetched once per call and kept for PROJECT_CACHE_MS.
  const metas = new Map<string, Promise<ProjectMeta>>()
  const all = [...merged, ...reviews.map((r) => r.pr)]
  for (const id of all.flatMap((i) => i.projectValues.map((v) => v.projectId))) {
    if (!metas.has(id)) metas.set(id, projectMeta(token, id, fetchImpl))
  }
  const projects = await Promise.all(metas.values())

  return { viewer, viewerName: name ?? null, items: merged, reviews, projects }
}
