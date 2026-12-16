import type { MineReason, MineSettings, ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
import { dedupItems } from '../rules/board'
import { gql } from './graphql'
import { normalizeIssues, normalizeProject, normalizeReviews } from './normalize'
import { PROJECT_QUERY, SEARCH_QUERY, VIEWER_QUERY } from './queries'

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

export async function fetchMine(
  token: string, mine: MineSettings, doneSince: string, fetchImpl: typeof fetch = fetch,
): Promise<{ viewer: string; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[] }> {
  const { viewer: { login: viewer } } = await gql<{ viewer: { login: string } }>(token, VIEWER_QUERY, {}, fetchImpl)

  const plan = searchPlan(mine, doneSince)
  const results = await Promise.all(plan.map((s) => searchAll(token, s.q, viewer, fetchImpl)))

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
