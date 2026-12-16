import type { MineReason, MineSettings, ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
import { dedupItems } from '../rules/board'
import { gql } from './graphql'
import { normalizeIssues, normalizeProject, normalizeReviews } from './normalize'
import { PARENTS_QUERY, PROJECT_QUERY, SEARCH_QUERY, VIEWER_QUERY } from './queries'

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
      { q: 'is:pr is:open review-requested:@me', kind: 'requested' },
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
  token: string, q: string, viewer: string, fetchImpl: typeof fetch,
): Promise<{ search: { nodes: unknown[] } }> {
  const nodes: unknown[] = []
  let cursor: string | null = null
  for (;;) {
    const page: SearchPage = await gql<SearchPage>(token, SEARCH_QUERY, { q, cursor, viewer }, fetchImpl)
    nodes.push(...page.search.nodes)
    if (!page.search.pageInfo.hasNextPage || !page.search.pageInfo.endCursor) break
    cursor = page.search.pageInfo.endCursor
  }
  return { search: { nodes } }
}

interface LightIssue {
  __typename: 'Issue'; id: string
  subIssuesSummary?: { total: number }; parent?: { id: string } | null
  subIssues?: unknown
}
const PARENT_BATCH = 20

/**
 * Gives each searched issue its sub-issue list and its parent in full (with
 * that parent's sub-issues), the shape normalizeIssues reads. A parent GitHub
 * does not return (no access) is dropped.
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
    batches.map((b) => gql<{ nodes: ({ id: string; subIssues?: unknown } | null)[] }>(token, PARENTS_QUERY, { ids: b }, fetchImpl)),
  )
  const parents = new Map(pages.flatMap((p) => p.nodes).filter((n) => n !== null).map((n) => [n.id, n]))
  for (const issue of issues) {
    const own = parents.get(issue.id)
    if (own) issue.subIssues = own.subIssues
    if (issue.parent) issue.parent = parents.get(issue.parent.id) ?? null
  }
}

export async function fetchMine(
  token: string, mine: MineSettings, doneSince: string, fetchImpl: typeof fetch = fetch,
): Promise<{ viewer: string; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[] }> {
  const { viewer: { login: viewer } } = await gql<{ viewer: { login: string } }>(token, VIEWER_QUERY, {}, fetchImpl)

  const plan = searchPlan(mine, doneSince)
  const results = await Promise.all(plan.map((s) => searchAll(token, s.q, viewer, fetchImpl)))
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

  // Each project a card can show, fetched once per call.
  const metas = new Map<string, Promise<ProjectMeta>>()
  const all = [...merged, ...reviews.map((r) => r.pr)]
  for (const id of all.flatMap((i) => i.projectValues.map((v) => v.projectId))) {
    if (!metas.has(id)) metas.set(id, gql(token, PROJECT_QUERY, { id }, fetchImpl).then(normalizeProject))
  }
  const projects = await Promise.all(metas.values())

  return { viewer, items: merged, reviews, projects }
}
