import type { MineReason, MineSettings, ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
import { dedupItems } from '../rules/board'
import { GithubError, ResourceLimitError, gql } from './graphql'
import { normalizeIssues, normalizeProject, normalizeReviews } from './normalize'
import {
  PARENTS_QUERY, PROJECT_ITEMS_QUERY, PROJECT_QUERY, REVIEWED_SEARCH_QUERY, SEARCH_QUERY, SUB_ISSUES_PAGE_QUERY, VIEWER_QUERY,
} from './queries'

/** Project metadata (fields, options, iterations) changes rarely: it is kept in memory this long. */
export const PROJECT_CACHE_MS = 30 * 60_000
const projectCache = new Map<string, { meta: ProjectMeta; at: number }>()

/** Forgets the kept project metadata (on sign-out, so another account fetches its own). */
export function clearProjectCache(): void {
  projectCache.clear()
}

/** Null for a project GitHub gives no more (deleted since, or out of the token's reach): its items show without it. */
async function projectMeta(token: string, id: string, fetchImpl: typeof fetch): Promise<ProjectMeta | null> {
  const kept = projectCache.get(id)
  if (kept && Date.now() - kept.at < PROJECT_CACHE_MS) return kept.meta
  const raw = await ask<{ node: unknown }>(token, PROJECT_QUERY, { id }, fetchImpl)
  if (!raw.node) return null
  const meta = normalizeProject(raw)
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

interface ItemsPage { node: { items: PageOf<{ content: unknown }> } | null }

/** Runs `fn` over `items`, at most `limit` at once, keeping their order: GitHub refuses many heavy requests at once. */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/** How many of the whole board's heavy requests run at once. */
const BOARD_CONCURRENCY = 2
/** A page's size, halved each time GitHub finds a page too heavy, down to the smallest. */
const PAGE = 50
/** A project's items take GitHub longer: 50 come close to the ten seconds after which its gateway gives up, 25 take three. */
const BOARD_PAGE = 25
const SMALLEST_PAGE = 10

/** GitHub's gateway gave up on a heavy request (502, 504): it usually answers the same one on a second try. */
const gatewayTimeout = (e: unknown) => e instanceof GithubError && (e.status === 502 || e.status === 504)

/** Asking for less can help: GitHub said the request is too heavy, or its gateway gave up on it. */
const tooHeavy = (e: unknown) => e instanceof ResourceLimitError || gatewayTimeout(e)

/** One request, asked once more, as it was, after a gateway timeout. */
async function ask<T>(token: string, query: string, variables: object, fetchImpl: typeof fetch): Promise<T> {
  try {
    return await gql<T>(token, query, variables, fetchImpl)
  } catch (e) {
    if (!gatewayTimeout(e)) throw e
    return gql<T>(token, query, variables, fetchImpl)
  }
}

interface PageOf<N> { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: N[] }

/** Every node of a list, page by page; null from `read` ends it. A page too heavy is asked smaller, and the rest at that size. */
async function allPages<N>(
  start: number, read: (send: typeof ask, cursor: string | null, first: number) => Promise<PageOf<N> | null>,
): Promise<N[]> {
  const nodes: N[] = []
  let cursor: string | null = null
  let first = start
  for (;;) {
    let page: PageOf<N> | null
    try {
      // The same request again only when it cannot get smaller.
      page = await read(first > SMALLEST_PAGE ? gql : ask, cursor, first)
    } catch (e) {
      if (!tooHeavy(e) || first <= SMALLEST_PAGE) throw e
      first = Math.max(SMALLEST_PAGE, Math.floor(first / 2))
      continue
    }
    if (!page) return nodes
    nodes.push(...page.nodes)
    if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor) return nodes
    cursor = page.pageInfo.endCursor
  }
}

/** Every result of one search. */
async function searchAll(
  token: string, q: string, query: string, viewer: string, fetchImpl: typeof fetch,
): Promise<{ search: { nodes: unknown[] } }> {
  const nodes = await allPages(PAGE, async (send, cursor, first) =>
    (await send<{ search: PageOf<unknown> }>(token, query, { q, cursor, viewer, first }, fetchImpl)).search)
  return { search: { nodes } }
}

/** Every item of one project that a filter keeps, in the search's shape. */
async function projectItems(
  token: string, id: string, q: string, viewer: string, fetchImpl: typeof fetch,
): Promise<{ search: { nodes: unknown[] } }> {
  const nodes = await allPages(BOARD_PAGE, async (send, cursor, first) =>
    (await send<ItemsPage>(token, PROJECT_ITEMS_QUERY, { id, q, cursor, viewer, first }, fetchImpl)).node?.items ?? null)
  return { search: { nodes: nodes.map((n) => n.content) } }
}

type SubIssuePage = PageOf<unknown>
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
    const page = await ask<{ node: { subIssues: SubIssuePage } | null }>(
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
  // A batch GitHub finds too heavy is split in two, until each part passes or is a single parent.
  const parentsOf = async (ids: string[]): Promise<(ParentNode | null)[]> => {
    try {
      return (await (ids.length > 1 ? gql : ask)<{ nodes: (ParentNode | null)[] }>(token, PARENTS_QUERY, { ids }, fetchImpl)).nodes
    } catch (e) {
      if (!tooHeavy(e) || ids.length < 2) throw e
      const half = Math.ceil(ids.length / 2)
      return [...await parentsOf(ids.slice(0, half)), ...await parentsOf(ids.slice(half))]
    }
  }
  const pages = await mapLimit(batches, BOARD_CONCURRENCY, parentsOf)
  const parents = new Map(pages.flat().filter((n) => n !== null).map((n) => [n.id, n]))
  await mapLimit([...parents.values()], BOARD_CONCURRENCY, (p) => completeSubIssues(token, p, fetchImpl))
  for (const issue of issues) {
    const own = parents.get(issue.id)
    if (own) {
      issue.subIssues = own.subIssues
      issue.subIssuesSummary = own.subIssuesSummary
    }
    if (issue.parent) issue.parent = parents.get(issue.parent.id) ?? null
  }
}

/** The projects these items are on, each fetched once per call and kept for PROJECT_CACHE_MS. */
async function metasOf(token: string, items: WorkItem[], fetchImpl: typeof fetch): Promise<ProjectMeta[]> {
  const metas = new Map<string, Promise<ProjectMeta | null>>()
  for (const id of items.flatMap((i) => i.projectValues.map((v) => v.projectId))) {
    if (!metas.has(id)) metas.set(id, projectMeta(token, id, fetchImpl))
  }
  return (await Promise.all(metas.values())).filter((m) => m !== null)
}

/**
 * The whole board: every item of these projects that is open, or closed since `doneSince`, with no reason to be mine.
 * Fetched apart from my work, after it, because a large project takes many pages; only the expanded board reads it,
 * while everything that counts my work (Your day, the menu-bar dot, notifications, Standup) keeps to fetchMine's.
 */
export async function fetchBoard(
  token: string, projectIds: readonly string[], doneSince: string, viewer: string, fetchImpl: typeof fetch = fetch,
): Promise<{ items: WorkItem[]; projects: ProjectMeta[] }> {
  const streams = projectIds.flatMap((id) => [{ id, q: 'is:open' }, { id, q: `is:closed closed:>=${doneSince}` }])
  const pages = await mapLimit(streams, BOARD_CONCURRENCY, (s) => projectItems(token, s.id, s.q, viewer, fetchImpl))
  await hydrateParents(token, pages, fetchImpl)
  const items = dedupItems(pages.flatMap((p) => normalizeIssues(p, null)))
  return { items, projects: await metasOf(token, items, fetchImpl) }
}

/** The projects my work is on: the whole board's. */
export const projectIdsOf = (items: WorkItem[], reviews: ReviewItem[]): string[] =>
  [...new Set([...items, ...reviews.map((r) => r.pr)].flatMap((i) => i.projectValues.map((v) => v.projectId)))]

export async function fetchMine(
  token: string, mine: MineSettings, doneSince: string, fetchImpl: typeof fetch = fetch,
): Promise<{
  viewer: string; viewerName: string | null; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]
}> {
  const { viewer: { login: viewer, name } } = await ask<{ viewer: { login: string; name: string | null } }>(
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

  // Each project a card can show.
  const projects = await metasOf(token, [...merged, ...reviews.map((r) => r.pr)], fetchImpl)
  return { viewer, viewerName: name ?? null, items: merged, reviews, projects }
}
