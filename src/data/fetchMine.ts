import type { MineReason, MineSettings, ProjectMeta, ReviewItem, WorkItem } from '../domain/types'
import { dedupItems } from '../rules/board'
import { GithubError, ResourceLimitError, gql } from './graphql'
import { normalizeIssues, normalizeProject, normalizeReviews } from './normalize'
import { addPullNotes } from './pullNotes'
import {
  ITEMS_QUERY, PARENTS_QUERY, PROJECT_LIST_QUERY, PROJECT_QUERY, REVIEWED_ITEMS_QUERY, SEARCH_QUERY, SUB_ISSUES_PAGE_QUERY, VIEWER_QUERY,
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

interface ListPage { node: { items: PageOf<{ content: ListedItem | null }> } | null }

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
/** How many reads of my work run at once: they are few, and the board waits for them. */
const MINE_CONCURRENCY = 4
/** A light list's page, as many as GitHub gives; halved each time GitHub finds a page too heavy, down to the smallest. */
const LIST_PAGE = 100
/** Items read by id in one request: 50 come close to the ten seconds after which GitHub's gateway gives up, 25 take three. */
const ITEM_BATCH = 25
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

/** What the list says of an item: enough to know which issues to read with their sub-issues. */
interface ListedItem { __typename: string; id?: string; subIssuesSummary?: { total: number }; parent?: { id: string } | null }

/** Every result of one search. */
async function listSearch(token: string, q: string, fetchImpl: typeof fetch): Promise<ListedItem[]> {
  const nodes = await allPages(LIST_PAGE, async (send, cursor, first) =>
    (await send<{ search: PageOf<ListedItem | null> }>(token, SEARCH_QUERY, { q, cursor, first }, fetchImpl)).search)
  return nodes.filter((n): n is ListedItem => !!n?.id)
}

/** What is on one project that a filter keeps, drafts left out. */
async function listProject(token: string, id: string, q: string, fetchImpl: typeof fetch): Promise<ListedItem[]> {
  const nodes = await allPages(LIST_PAGE, async (send, cursor, first) =>
    (await send<ListPage>(token, PROJECT_LIST_QUERY, { id, q, cursor, first }, fetchImpl)).node?.items ?? null)
  return nodes.map((n) => n.content).filter((c): c is ListedItem => !!c?.id)
}

type SubIssuePage = PageOf<unknown>
interface ParentNode { id: string; subIssuesSummary?: { total: number }; subIssues?: SubIssuePage }
/** Twenty parents with many sub-issues are often too heavy, which costs ten seconds to find out. */
const PARENT_BATCH = 10

const inBatches = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

/** Things by id, null for one the token cannot see. A batch GitHub finds too heavy is split in two, down to single ones. */
async function nodesById<N>(token: string, query: string, ids: string[], variables: object, fetchImpl: typeof fetch): Promise<(N | null)[]> {
  try {
    return (await (ids.length > 1 ? gql : ask)<{ nodes: (N | null)[] }>(token, query, { ids, ...variables }, fetchImpl)).nodes
  } catch (e) {
    if (!tooHeavy(e) || ids.length < 2) throw e
    const half = Math.ceil(ids.length / 2)
    return [
      ...await nodesById<N>(token, query, ids.slice(0, half), variables, fetchImpl),
      ...await nodesById<N>(token, query, ids.slice(half), variables, fetchImpl),
    ]
  }
}

/** The issues to read with their sub-issues: those that have some, and the parents of the others. */
function parentIds(issues: Omit<ListedItem, '__typename'>[]): string[] {
  const ids = new Set<string>()
  for (const issue of issues) {
    if ((issue.subIssuesSummary?.total ?? 0) > 0) ids.add(issue.id!)
    if (issue.parent) ids.add(issue.parent.id)
  }
  return [...ids]
}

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
 * Reads the listed items in full, each once: an issue with its complete sub-issues and its parent in full (with that
 * parent's sub-issues), the shape normalizeIssues reads. One the token cannot see comes back null (gql accepts NOT_FOUND
 * and FORBIDDEN as partial data): it is left out, or as a parent, the issue has none. `reviewed` are the pull requests to
 * read with each review of mine, not only the latest.
 */
async function readItems(
  token: string, listed: ReadonlyMap<string, ListedItem>, viewer: string, limit: number, fetchImpl: typeof fetch, reviewed: ReadonlySet<string> = new Set(),
): Promise<Map<string, unknown>> {
  // An issue with sub-issues comes with them, and has every field an item has. Those are the slowest, so first.
  const parents = parentIds([...listed.values()])
  const withSubs = new Set(parents)
  const items = [...listed.keys()].filter((id) => !withSubs.has(id))
  const read = (query: string, size: number, ids: string[], variables: object = {}) =>
    inBatches(ids, size).map((batch) => () => nodesById<ParentNode>(token, query, batch, variables, fetchImpl))
  const nodes = (await mapLimit([
    ...read(PARENTS_QUERY, PARENT_BATCH, parents),
    ...read(REVIEWED_ITEMS_QUERY, ITEM_BATCH, items.filter((id) => reviewed.has(id)), { viewer }),
    ...read(ITEMS_QUERY, ITEM_BATCH, items.filter((id) => !reviewed.has(id)), { viewer }),
  ], limit, (job) => job())).flat()
  const byId = new Map(nodes.filter((n) => n !== null).map((n) => [n.id, n]))
  await mapLimit(parents.flatMap((id) => byId.get(id) ?? []), limit, (p) => completeSubIssues(token, p, fetchImpl))
  await addPullNotes(token, [...byId.values()], limit, fetchImpl)
  return new Map([...listed].flatMap(([id, l]): [string, unknown][] => {
    const node = byId.get(id)
    if (!node) return []
    return [[id, l.__typename === 'Issue' ? { ...node, parent: l.parent ? byId.get(l.parent.id) ?? null : null } : node]]
  }))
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
  const lists = await mapLimit(streams, BOARD_CONCURRENCY, (s) => listProject(token, s.id, s.q, fetchImpl))
  const listed = new Map(lists.flat().map((i) => [i.id!, i]))
  const found = [...(await readItems(token, listed, viewer, BOARD_CONCURRENCY, fetchImpl)).values()]
  const items = dedupItems(normalizeIssues({ search: { nodes: found } }, null))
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
  const plan = searchPlan(mine, doneSince)
  const [{ viewer: { login: viewer, name } }, lists] = await Promise.all([
    ask<{ viewer: { login: string; name: string | null } }>(token, VIEWER_QUERY, {}, fetchImpl),
    Promise.all(plan.map((s) => listSearch(token, s.q, fetchImpl))),
  ])
  const listed = new Map(lists.flat().map((i) => [i.id!, i]))
  const reviewedIds = new Set(lists.flatMap((l, i) => (plan[i].kind === 'reviewed' ? l.map((n) => n.id!) : [])))
  const nodes = await readItems(token, listed, viewer, MINE_CONCURRENCY, fetchImpl, reviewedIds)
  const results = lists.map((l) => ({ search: { nodes: l.flatMap((n) => nodes.get(n.id!) ?? []) } }))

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
