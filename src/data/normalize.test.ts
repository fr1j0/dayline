import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import searchIssues from './__fixtures__/search-issues.json'
import searchReviews from './__fixtures__/search-reviews.json'
import projectMeta from './__fixtures__/project-meta.json'
import scopeError from './__fixtures__/scope-error.json'
import { normalizeIssues, normalizeProject, normalizeReviews } from './normalize'
import { GithubError, RateLimitError, REQUEST_TIMEOUT_MS, ResourceLimitError, TokenScopeError, gql } from './graphql'
import { PROJECT_CACHE_MS, buildSearchQueries, clearProjectCache, fetchBoard, fetchMine, projectIdsOf } from './fetchMine'
import { ITEMS_QUERY, PARENTS_QUERY, REVIEWED_ITEMS_QUERY, SEARCH_QUERY, SUB_ISSUES_PAGE_QUERY } from './queries'

const byId = (id: string) => normalizeIssues(searchIssues, 'assigned').find((i) => i.id === id)!

describe('normalizeIssues', () => {
  it('maps type, labels, state and the reason', () => {
    const bug = byId('I_12')
    expect(bug).toMatchObject({
      kind: 'issue', number: 12, repo: 'acme-corp/kite-app', state: 'open', closedReason: null,
      issueType: 'Bug', labels: ['ui'], reasons: ['assigned'], parentId: 'I_5',
    })
    expect(byId('I_20')).toMatchObject({ state: 'closed', closedReason: 'duplicate', issueType: null, labels: ['bug', 'player'] })
    expect(byId('I_5').subIssues.find((s) => s.id === 'I_13')?.closedReason).toBe('not_planned')
    expect(byId('I_30').subIssues.find((s) => s.id === 'I_32')?.closedReason).toBe('completed')
  })

  it('maps assignees to people with their avatars, and an item with none to an empty list', () => {
    expect(byId('I_12').people).toEqual([
      { login: 'rowan-dev', avatarUrl: 'https://avatars.githubusercontent.com/u/1001?s=40' },
      { login: 'mira-k', avatarUrl: 'https://avatars.githubusercontent.com/u/1002?s=40' },
    ])
    expect(byId('PR_50').people).toEqual([{ login: 'tam-o', avatarUrl: 'https://avatars.githubusercontent.com/u/1003?s=40' }])
    expect(byId('I_20').people).toEqual([])
  })

  it('keeps only https avatars, leaving out anyone whose avatar URL is not https', () => {
    // PR_50 also lists lee-w (http) and kai-m (a javascript: URL).
    expect(byId('PR_50').people.map((p) => p.login)).toEqual(['tam-o'])
  })

  it('maps project field values by field name', () => {
    const [kite, ops] = byId('I_12').projectValues
    expect(kite).toEqual({
      projectId: 'PVT_kite1', updatedAt: '2026-12-14T09:00:00Z',
      // A bug with a bug-specific status field uses it.
      status: { fieldName: 'Bug Status', option: 'Fixing' },
      iterationId: 'it_b', size: 3, estimate: 2, targetDate: '2026-12-18', priority: 'High',
    })
    expect(ops).toEqual({
      projectId: 'PVT_ops2', updatedAt: '2026-12-02T09:00:00Z',
      status: { fieldName: 'Status', option: 'Backlog' },
      iterationId: null, size: 'M', estimate: null, targetDate: null, priority: null,
    })
  })

  it('maps sub-issues one level deep', () => {
    const parent = byId('I_30')
    expect(parent.subIssues.map((s) => s.id)).toEqual(['I_31', 'I_32'])
    expect(parent.subIssues[0]).toMatchObject({ parentId: 'I_30', reasons: [], subIssues: [] })
    expect(parent.subIssuesTotal).toBe(2)
    expect(parent.subIssues[0].projectValues[0].status).toEqual({ fieldName: 'Status', option: 'Todo' })
  })

  it('adds a parent that is not in the results, with no reasons', () => {
    const parent = byId('I_5')
    expect(parent.reasons).toEqual([])
    expect(parent.subIssues.map((s) => s.id)).toEqual(['I_12', 'I_13'])
  })

  it('maps closing pull requests with checks and review decision', () => {
    expect(byId('I_12').pulls).toEqual([
      { number: 40, url: 'https://github.com/acme-corp/kite-app/pull/40', state: 'open', isDraft: false, checks: 'fail', reviewDecision: 'review_required', title: 'Keep the banner still', author: 'jo-park' },
      { number: 41, url: 'https://github.com/acme-corp/kite-app/pull/41', state: 'merged', isDraft: false, checks: 'pass', reviewDecision: 'approved' },
      { number: 42, url: 'https://github.com/acme-corp/kite-app/pull/42', state: 'closed', isDraft: true, checks: 'pending', reviewDecision: 'changes_requested' },
      { number: 43, url: 'https://github.com/acme-corp/kite-app/pull/43', state: 'open', isDraft: false, checks: 'fail', reviewDecision: null },
      { number: 44, url: 'https://github.com/acme-corp/kite-app/pull/44', state: 'open', isDraft: false, checks: 'pending', reviewDecision: null },
      { number: 45, url: 'https://github.com/acme-corp/kite-app/pull/45', state: 'open', isDraft: false, checks: 'none', reviewDecision: null },
    ])
  })

  it("reads each closing pull request's title and author, which is how Dayline knows mine", () => {
    for (const q of [ITEMS_QUERY, PARENTS_QUERY, SUB_ISSUES_PAGE_QUERY]) {
      expect(q).toMatch(/closedByPullRequestsReferences\([^)]*\) \{\s*nodes \{ id number title url state isDraft reviewDecision author \{ login \}/)
    }
  })

  it('reads when a status was set and when an issue was last reopened, sub-issues too', () => {
    for (const q of [ITEMS_QUERY, PARENTS_QUERY, SUB_ISSUES_PAGE_QUERY]) {
      expect(q).toMatch(/ProjectV2ItemFieldSingleSelectValue \{ name updatedAt /)
      expect(q).toMatch(/timelineItems\(last: 1, itemTypes: \[REOPENED_EVENT\]\)/)
    }
    const issue = {
      __typename: 'Issue', id: 'I_r', number: 1, title: 't', url: 'u', state: 'OPEN', stateReason: 'REOPENED', closedAt: null,
      updatedAt: '2026-12-15T00:00:00Z', repository: { nameWithOwner: 'acme/app' }, issueType: null, labels: { nodes: [] },
      timelineItems: { nodes: [{ createdAt: '2026-12-14T00:00:00Z' }] }, closedByPullRequestsReferences: { nodes: [] },
      projectItems: { nodes: [{ updatedAt: '2026-12-15T00:00:00Z', project: { id: 'p1' }, fieldValues: { nodes: [
        { __typename: 'ProjectV2ItemFieldSingleSelectValue', name: 'Done', updatedAt: '2026-12-01T00:00:00Z', field: { name: 'Status' } },
      ] } }] },
    }
    const read = (node: object) => normalizeIssues({ search: { nodes: [node] } }, 'assigned')[0]
    expect(read(issue).reopenedAt).toBe('2026-12-14T00:00:00Z')
    expect(read(issue).projectValues[0].status).toEqual({ fieldName: 'Status', option: 'Done', setAt: '2026-12-01T00:00:00Z' })
    // Closed again since: the reopening is over.
    expect(read({ ...issue, state: 'CLOSED', stateReason: 'COMPLETED' }).reopenedAt).toBeUndefined()
  })

  it('gives a pull request its own pull signal', () => {
    const pr = normalizeIssues(searchIssues, 'created').find((i) => i.id === 'PR_50')!
    expect(pr).toMatchObject({ kind: 'pr', state: 'open', reasons: ['created'], repo: 'acme-corp/kite-engine' })
    expect(pr.pulls).toEqual([
      { number: 50, url: 'https://github.com/acme-corp/kite-engine/pull/50', state: 'open', isDraft: true, checks: 'pass', reviewDecision: null, title: 'Bump the audio engine', author: 'rowan-dev' },
    ])
  })
})

describe('normalizeReviews', () => {
  const reviews = normalizeReviews(searchReviews, 'rowan-dev')
  const state = (n: number) => reviews.find((r) => r.pr.number === n)

  it('sets the review state, preferring requested', () => {
    expect(reviews.map((r) => [r.pr.number, r.reviewState])).toEqual([
      [60, 'requested'], [61, 'rereview'], [62, 'submitted'], [63, 'submitted'],
    ])
  })
  it('shows the author who asked for the review as the card person', () => {
    expect(state(60)?.pr.people).toEqual([{ login: 'mira-k', avatarUrl: 'https://avatars.githubusercontent.com/u/1002?s=40' }])
  })
  it('names the author as requester and keeps the latest review time', () => {
    expect(state(60)).toMatchObject({ requestedBy: 'mira-k', submittedAt: '2026-12-11T09:00:00Z' })
    expect(state(62)).toMatchObject({ requestedBy: 'mira-k', submittedAt: '2026-12-13T09:00:00Z' })
    expect(state(62)?.pr).toMatchObject({ kind: 'pr', state: 'merged', reasons: ['review'] })
    expect(state(62)?.pr.pulls[0].number).toBe(62)
  })
  it('skips my own pull requests and ones without my review', () => {
    expect(state(64)).toBeUndefined()
    expect(state(65)).toBeUndefined()
  })
  it('keeps the time of every review I submitted, oldest first, for browsing past days', () => {
    // Invented: two reviews of mine out of order, a pending one with no time, and someone else's.
    const pr = JSON.parse(JSON.stringify(searchReviews.reviewed.search.nodes.find((n: { number?: number }) => n?.number === 62)))
    pr.reviews.nodes = [
      { submittedAt: '2026-12-14T09:00:00Z', author: { login: 'rowan-dev' } },
      { submittedAt: '2026-12-10T09:00:00Z', author: { login: 'rowan-dev' } },
      { submittedAt: null, author: { login: 'rowan-dev' } },
      { submittedAt: '2026-12-12T09:00:00Z', author: { login: 'mira-k' } },
    ]
    const [r] = normalizeReviews({ requested: null, reviewed: { search: { nodes: [pr] } } }, 'rowan-dev')
    expect(r.submittedDates).toEqual(['2026-12-10T09:00:00Z', '2026-12-14T09:00:00Z'])
    expect(r.submittedAt).toBe('2026-12-14T09:00:00Z')
  })
  it("takes a re-requested pull's review times from the reviewed search, which has them all", () => {
    const fromReviewed = JSON.parse(JSON.stringify(searchReviews.reviewed.search.nodes.find((n: { number?: number }) => n?.number === 62)))
    fromReviewed.reviews.nodes = [
      { submittedAt: '2026-12-10T09:00:00Z', author: { login: 'rowan-dev' } },
      { submittedAt: '2026-12-14T09:00:00Z', author: { login: 'rowan-dev' } },
    ]
    const fromRequested = { ...fromReviewed, reviews: { nodes: [fromReviewed.reviews.nodes[1]] } }
    const [r] = normalizeReviews(
      { requested: { search: { nodes: [fromRequested] } }, reviewed: { search: { nodes: [fromReviewed] } } }, 'rowan-dev',
    )
    expect(r).toMatchObject({ reviewState: 'requested', submittedDates: ['2026-12-10T09:00:00Z', '2026-12-14T09:00:00Z'] })
  })
  it('asks only the reviewed search for my recent reviews; the others need just the last one', () => {
    expect(REVIEWED_ITEMS_QUERY).toMatch(/reviews\(author: \$viewer, last: 10,/)
    expect(ITEMS_QUERY).toMatch(/reviews\(author: \$viewer, last: 1,/)
  })
})

describe('normalizeProject', () => {
  const p = normalizeProject(projectMeta)

  it('reads the identity of the project', () => {
    expect(p).toMatchObject({ id: 'PVT_kite1', number: 4, title: 'Kite roadmap', owner: 'acme-corp' })
  })
  it('takes Status and "... Status" fields as status fields', () => {
    expect(p.statusFields).toEqual([
      { id: 'F_status', name: 'Status', options: ['Todo', 'In progress', 'Done'] },
      { id: 'F_bugstatus', name: 'Bug Status', options: ['Triage', 'Fixing', 'Fixed'] },
    ])
  })
  it('takes the first iteration field, completed iterations included', () => {
    expect(p.iteration?.fieldName).toBe('Sprint')
    expect(p.iteration?.iterations.map((i) => [i.id, i.startDate, i.durationDays])).toEqual([
      ['it_a', '2026-11-30', 14], ['it_b', '2026-12-14', 14], ['it_c', '2026-12-28', 14],
    ])
  })
  it('prefers points over a T-shirt size, and reads estimate, target date and priority', () => {
    expect(p.size).toEqual({ fieldName: 'Story points', kind: 'points' })
    expect(p.estimateFieldName).toBe('Estimate')
    expect(p.targetDateFieldName).toBe('Target date')
    expect(p.priority).toEqual({ fieldName: 'Priority', options: ['Urgent', 'High', 'Low'] })
  })
  it('falls back to a Size single select, and End date before Due date', () => {
    const nodes = projectMeta.node.fields.nodes.filter((f) => !['F_points', 'F_target'].includes(f.id))
    const q = normalizeProject({ node: { ...projectMeta.node, fields: { nodes: [...nodes, { __typename: 'ProjectV2Field', id: 'F_due', name: 'Due date', dataType: 'DATE' }] } } })
    expect(q.size).toEqual({ fieldName: 'Size', kind: 'tshirt' })
    expect(q.targetDateFieldName).toBe('End date')
  })
  it('gives a stable colour index in 0..5', () => {
    expect(normalizeProject(projectMeta).colorIndex).toBe(p.colorIndex)
    expect(p.colorIndex).toBeGreaterThanOrEqual(0)
    expect(p.colorIndex).toBeLessThanOrEqual(5)
  })
})

// The error a promise rejects with; fails the test if it resolves.
const rejection = (p: Promise<unknown>) =>
  p.then(
    () => { throw new Error('expected a rejection') },
    (e: Error & { missing?: string[]; status?: number }) => e,
  )
const respond = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }))

describe('gql', () => {
  it('sends the token as a bearer header to the GraphQL endpoint', async () => {
    const f = respond({ data: { viewer: { login: 'rowan-dev' } } })
    await expect(gql('tok', 'query { viewer { login } }', {}, f)).resolves.toEqual({ viewer: { login: 'rowan-dev' } })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.github.com/graphql')
    expect((init.headers as Record<string, string>).Authorization).toBe('bearer tok')
  })
  it('rejects with TokenScopeError naming the missing scope', async () => {
    const err = await rejection(gql('ghp_FAKE123', 'query {}', {}, respond(scopeError)))
    expect(err).toBeInstanceOf(TokenScopeError)
    expect(err.missing).toEqual(['read:project'])
    expect(err.message).not.toContain('ghp_FAKE123')
  })
  it('rejects with GithubError on HTTP 401', async () => {
    const err = await rejection(gql('tok', 'query {}', {}, respond({ message: 'Bad credentials' }, 401)))
    expect(err).toBeInstanceOf(GithubError)
    expect(err.status).toBe(401)
  })
  it('accepts partial data when every error is NOT_FOUND or FORBIDDEN', async () => {
    const body = {
      data: { nodes: [null, { id: 'I_1' }] },
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve' }, { type: 'FORBIDDEN', message: 'SAML enforcement' }],
    }
    await expect(gql('tok', 'query {}', {}, respond(body))).resolves.toEqual({ nodes: [null, { id: 'I_1' }] })
    const mixed = { ...body, errors: [...body.errors, { type: 'MAX_NODE_LIMIT_EXCEEDED', message: 'Too many nodes' }] }
    expect(await rejection(gql('tok', 'query {}', {}, respond(mixed)))).toBeInstanceOf(GithubError)
  })
  it('rejects with RateLimitError on a GraphQL RATE_LIMITED error, retrying at x-ratelimit-reset', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ data: null, errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }), {
      status: 200, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1797404700' },
    }))
    const err = await rejection(gql('tok', 'query {}', {}, f))
    expect(err).toBeInstanceOf(RateLimitError)
    expect((err as RateLimitError).resetAt).toBe(new Date(1797404700 * 1000).toISOString())
  })
  it.each([403, 429])('rejects with RateLimitError on HTTP %i with no requests remaining', async (status) => {
    const f = vi.fn(async () => new Response('{}', { status, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1797404700' } }))
    const err = await rejection(gql('tok', 'query {}', {}, f))
    expect(err).toBeInstanceOf(RateLimitError)
    expect((err as RateLimitError).resetAt).toBe('2026-12-16T07:05:00.000Z')
  })
  it('keeps a 403 with requests remaining a plain GithubError', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '12' } }))
    const err = await rejection(gql('tok', 'query {}', {}, f))
    expect(err).not.toBeInstanceOf(RateLimitError)
    expect(err).toBeInstanceOf(GithubError)
  })
  it('rejects with ResourceLimitError when GitHub finds a query too heavy, by type or by its message', async () => {
    const heavy = { data: null, errors: [{ type: 'RESOURCE_LIMITS_EXCEEDED', message: 'Resource limits for this query exceeded.' }] }
    const byType = await rejection(gql('tok', 'query {}', {}, respond(heavy)))
    expect(byType).toBeInstanceOf(ResourceLimitError)
    expect(byType).toBeInstanceOf(GithubError)
    const byMessage = await rejection(gql('tok', 'query {}', {}, respond({ data: null, errors: [{ message: 'Resource limits for this query exceeded.' }] })))
    expect(byMessage).toBeInstanceOf(ResourceLimitError)
  })
  it('rejects with RateLimitError on a secondary rate limit, waiting retry-after, else a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-18T08:00:00Z'))
    try {
      const withWait = vi.fn(async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '4000', 'retry-after': '120' } }))
      const a = await rejection(gql('tok', 'query {}', {}, withWait))
      expect(a).toBeInstanceOf(RateLimitError)
      expect((a as RateLimitError).resetAt).toBe('2026-12-18T08:02:00.000Z')
      const secondary = JSON.stringify({ message: 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.' })
      const b = await rejection(gql('tok', 'query {}', {}, vi.fn(async () => new Response(secondary, { status: 403 }))))
      expect(b).toBeInstanceOf(RateLimitError)
      expect((b as RateLimitError).resetAt).toBe('2026-12-18T08:01:00.000Z')
    } finally {
      vi.useRealTimers()
    }
  })
  it('rejects with GithubError on other GraphQL errors', async () => {
    const err = await rejection(gql('tok', 'query {}', {}, respond({ errors: [{ message: 'Field x does not exist' }] })))
    expect(err).toBeInstanceOf(GithubError)
    expect(err.message).toContain('Field x does not exist')
  })
  it.each([
    ['never answers', () => new Promise<Response>(() => {})],
    ['answers but never ends its body', async () => new Response(new ReadableStream())],
  ])('gives up on a request that %s, and cancels it', async (_what, hang) => {
    vi.useFakeTimers()
    try {
      const f = vi.fn((_url: unknown, _init?: RequestInit) => hang())
      const err = rejection(gql('tok', 'query {}', {}, f as unknown as typeof fetch))
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
      expect((await err).message).toBe('GitHub took too long to answer')
      expect(f.mock.calls[0][1]!.signal!.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
  it('leaves no timer running once a request is answered', async () => {
    vi.useFakeTimers()
    try {
      await gql('tok', 'query {}', {}, respond({ data: {} }))
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('buildSearchQueries', () => {
  it('builds one search per enabled option, closed ones bounded by the done window', () => {
    expect(buildSearchQueries({ assigned: true, reviews: true, created: false, mentions: false, teamReviews: false }, '2026-12-09')).toEqual([
      'is:open assignee:@me',
      'is:closed assignee:@me closed:>=2026-12-09',
      'author:@me is:pr is:open',
      'author:@me is:pr is:closed closed:>=2026-12-09',
      'is:pr is:open user-review-requested:@me',
      'is:pr reviewed-by:@me updated:>=2026-12-09',
    ])
    expect(buildSearchQueries({ assigned: false, reviews: false, created: true, mentions: true, teamReviews: true }, '2026-12-09')).toEqual([
      'author:@me is:pr is:open',
      'author:@me is:pr is:closed closed:>=2026-12-09',
      'author:@me is:issue is:open',
      'author:@me is:issue is:closed closed:>=2026-12-09',
      'mentions:@me is:open',
    ])
  })
  it('includes team review requests only when asked', () => {
    const q = buildSearchQueries({ assigned: false, reviews: true, created: false, mentions: false, teamReviews: true }, '2026-12-09')
    expect(q).toContain('is:pr is:open review-requested:@me')
    expect(q).not.toContain('is:pr is:open user-review-requested:@me')
  })
})

describe('what was raised on a pull request', () => {
  it('counts open comments and optional checks apart from what blocks it', () => {
    const node = {
      __typename: 'PullRequest', id: 'P1', number: 1, title: 't', url: 'u', state: 'OPEN', closedAt: null, updatedAt: '2026-12-15T00:00:00Z', isDraft: false,
      reviewDecision: 'APPROVED', repository: { nameWithOwner: 'acme/app' }, author: null, labels: { nodes: [] }, projectItems: { nodes: [] }, reviews: { nodes: [] },
      commits: { nodes: [{ commit: { committedDate: '', statusCheckRollup: { state: 'FAILURE' } } }] },
      notes: {
        reviewThreads: { nodes: [{ isResolved: false }, { isResolved: true }, { isResolved: false }] },
        commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { pageInfo: { hasNextPage: false }, nodes: [
          { name: 'lint', conclusion: 'FAILURE', isRequired: false }, { name: 'unit', conclusion: 'SUCCESS', isRequired: true }] } } } }] },
      },
    }
    const [pull] = normalizeIssues({ search: { nodes: [node] } }, 'created')[0].pulls
    expect(pull).toMatchObject({ checks: 'pass', optional: ['lint'], comments: 2 })
    expect(pull).not.toHaveProperty('blocking')
    // No answer about it is not the same as none.
    const [unread] = normalizeIssues({ search: { nodes: [{ ...node, notes: undefined }] } }, 'created')[0].pulls
    expect(unread).not.toHaveProperty('comments')
    const quiet = { ...node, notes: { ...node.notes, reviewThreads: { nodes: [] } } }
    expect(normalizeIssues({ search: { nodes: [quiet] } }, 'created')[0].pulls[0].comments).toBe(0)
  })
})

describe('fetchMine', () => {
  // The search returns light issues: a sub-issue count and the parent's id.
  // Sub-issue lists come from one batched follow-up query, for parents only.
  type Node = Record<string, unknown> & { id: string; subIssues?: { nodes: unknown[] }; parent?: { id: string } | null }
  const full = searchIssues.search.nodes as Node[]
  const light = full.map(({ subIssues, parent, ...rest }) => ({
    ...rest,
    ...(rest.__typename === 'Issue' ? { subIssuesSummary: { total: subIssues?.nodes.length ?? 0 }, parent: parent ? { id: parent.id } : null } : {}),
  }))
  // I_30's first page of sub-issues is not the last: one more comes from a follow-up page.
  const i30 = full.find((n) => n.id === 'I_30')!
  const extraSub = { ...(i30.subIssues!.nodes[0] as object), id: 'I_33', number: 33 }
  const parentsById = new Map<string, unknown>([
    ['I_30', { ...i30, subIssuesSummary: { total: 3 }, subIssues: { pageInfo: { hasNextPage: true, endCursor: 's1' }, nodes: i30.subIssues!.nodes } }],
    ['I_5', (() => {
      const p5 = full.find((n) => n.id === 'I_12')!.parent as Node
      return { ...p5, subIssuesSummary: { total: 2 }, subIssues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: p5.subIssues!.nodes } }
    })()],
  ])
  const page = (nodes: unknown[], next: string | null) =>
    ({ search: { pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes } })

  const reviewNodes = [...searchReviews.requested.search.nodes, ...searchReviews.reviewed.search.nodes] as Node[]
  // Another person's issue on the same project, for the whole board.
  const theirs = { ...light[0], id: 'I_900', number: 900, title: 'Someone else is on it' }
  const run = async (whole = false) => {
    const calls: { kind: string; vars: Record<string, unknown>; query: string }[] = []
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      const kind = query.includes('search(') ? 'search' : query.includes('items(first') ? 'list' : query.includes('query Items(') ? 'items' : query.includes('nodes(ids') ? 'parents'
        : query.includes('query PullNotes(') ? 'notes' : query.includes('subIssues(') ? 'subpage' : query.includes('viewer') ? 'viewer' : 'project'
      calls.push({ kind, vars: variables, query })
      let data: unknown
      if (kind === 'notes') data = {}
      else if (kind === 'viewer') data = { viewer: { login: 'rowan-dev', name: 'Rowan de Vries' } }
      else if (kind === 'project') data = { node: { ...projectMeta.node, id: variables.id } }
      else if (kind === 'parents') data = { nodes: (variables.ids as string[]).map((id) => parentsById.get(id) ?? null) }
      else if (kind === 'items') data = { nodes: (variables.ids as string[]).map((id) => [theirs, ...light, ...reviewNodes].find((n) => n.id === id) ?? null) }
      else if (kind === 'list') {
        const nodes = variables.q === 'is:open' ? [{ content: theirs }, { content: light[0] }, { content: null }] : []
        data = { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } }
      } else if (kind === 'subpage') data = { node: { subIssues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [extraSub] } } }
      else if (variables.q === 'is:open assignee:@me') data = variables.cursor ? page(light.slice(1), null) : page(light.slice(0, 1), 'c1')
      else if (variables.q.includes('review-requested')) data = searchReviews.requested
      else if (variables.q.includes('reviewed-by')) data = searchReviews.reviewed
      else data = page([], null)
      return new Response(JSON.stringify({ data }))
    })
    const out = await fetchMine('tok', { assigned: true, reviews: true, created: false, mentions: false, teamReviews: false }, '2026-12-09', f as unknown as typeof fetch)
    const board = whole ? await fetchBoard('tok', projectIdsOf(out.items, out.reviews), '2026-12-09', out.viewer, f as unknown as typeof fetch) : null
    return { out: { ...out, board: board?.items ?? null }, calls }
  }

  it('asks a project page once more when GitHub\'s gateway times out (502), and gives up when it keeps failing', async () => {
    const empty = { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ content: theirs }] } } }
    const serve = (fails: number) => {
      let left = fails
      return vi.fn(async (_url: string, init: RequestInit) => {
        const { query, variables } = JSON.parse(init.body as string)
        if (query.includes('nodes(ids')) return new Response(JSON.stringify({ data: { nodes: variables.ids.map(() => null) } }))
        if (!query.includes('items(first')) return new Response(JSON.stringify({ data: { node: { ...projectMeta.node, id: variables.id } } }))
        return left-- > 0 ? new Response('', { status: 502, statusText: 'Bad Gateway' }) : new Response(JSON.stringify({ data: empty }))
      }) as unknown as typeof fetch
    }
    clearProjectCache()
    const once = await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', serve(1)).catch((e: Error) => e)
    expect(once).not.toBeInstanceOf(Error)
    const down = serve(Infinity)
    expect(await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', down).catch((e: Error) => e)).toBeInstanceOf(Error)
    // An outage ends soon: at most six tries (100, 50, 25, 12, 10, 10) for each of the two lists.
    expect(vi.mocked(down).mock.calls.length).toBeLessThanOrEqual(12)
  })

  it('asks for less when GitHub\'s gateway gives up on a heavy request (502): smaller pages, fewer parents', async () => {
    const pages: number[] = []
    const parents: number[] = []
    const gone = () => new Response('', { status: 502, statusText: 'Bad Gateway' })
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      if (query.includes('nodes(ids')) {
        parents.push(variables.ids.length)
        return variables.ids.length > 1 ? gone() : new Response(JSON.stringify({ data: { nodes: [null] } }))
      }
      if (!query.includes('items(first')) return new Response(JSON.stringify({ data: { node: { ...projectMeta.node, id: variables.id } } }))
      const list = (nodes: object[]) => new Response(JSON.stringify({ data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } }))
      if (variables.q !== 'is:open') return list([])
      pages.push(variables.first)
      if (variables.first > 12) return gone()
      return list(['I_a', 'I_b'].map((id) => ({ content: { ...theirs, id, subIssuesSummary: { total: 1 }, parent: null } })))
    }) as unknown as typeof fetch
    await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', f)
    expect(pages).toEqual([100, 50, 25, 12])
    expect(parents).toEqual([2, 1, 1])
  })

  it('asks a page GitHub finds too heavy again, smaller each time down to 10 items, and keeps that size', async () => {
    const pages: number[] = []
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      if (query.includes('nodes(ids')) return new Response(JSON.stringify({ data: { nodes: variables.ids.map(() => null) } }))
      if (!query.includes('items(first')) return new Response(JSON.stringify({ data: { node: { ...projectMeta.node, id: variables.id } } }))
      if (variables.q !== 'is:open') return new Response(JSON.stringify({ data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } }))
      pages.push(variables.first)
      if (variables.first > 12) return new Response(JSON.stringify({ data: null, errors: [{ type: 'RESOURCE_LIMITS_EXCEEDED', message: 'Resource limits for this query exceeded.' }] }))
      const next = variables.cursor ? null : 'p2'
      return new Response(JSON.stringify({ data: { node: { items: { pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes: [{ content: theirs }] } } } }))
    }) as unknown as typeof fetch
    await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', f)
    expect(pages).toEqual([100, 50, 25, 12, 12])
    const tooSmall = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      if (!query.includes('items(first')) return new Response(JSON.stringify({ data: { node: { ...projectMeta.node, id: variables.id } } }))
      return new Response(JSON.stringify({ data: null, errors: [{ type: 'RESOURCE_LIMITS_EXCEEDED', message: 'Resource limits for this query exceeded.' }] }))
    }) as unknown as typeof fetch
    expect(await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', tooSmall).catch((e: Error) => e)).toBeInstanceOf(ResourceLimitError)
  })

  /** My work with a parent issue and one on two projects, each kind of request failing its first `fails` times with a 502. */
  const mineWith502 = (failing: string, fails: number) => {
    let left = fails
    const none = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }
    return vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      const kind = query.includes('search(') ? 'search' : query.includes('query Items(') ? 'items' : query.includes('nodes(ids') ? 'parents'
        : query.includes('subIssues(') ? 'subpage' : query.includes('viewer {') ? 'viewer' : 'project'
      if (kind === failing && left-- > 0) return new Response('', { status: 502, statusText: 'Bad Gateway' })
      const data = kind === 'viewer' ? { viewer: { login: 'me', name: null } }
        : kind === 'search' ? { search: variables.q === 'is:open assignee:@me' ? { ...none, nodes: light.filter((n) => n.id === 'I_30' || n.id === 'I_12') } : none }
          : kind === 'items' ? { nodes: variables.ids.map((id: string) => light.find((n) => n.id === id) ?? null) } : kind === 'parents' ? { nodes: variables.ids.map((id: string) => parentsById.get(id) ?? null) }
            : kind === 'subpage' ? { node: { subIssues: { ...none, nodes: [extraSub] } } }
              : { node: { ...projectMeta.node, id: variables.id } }
      return new Response(JSON.stringify({ data }))
    }) as unknown as typeof fetch
  }
  const myWork = { assigned: true, reviews: false, created: false, mentions: false, teamReviews: false }

  it.each(['viewer', 'search', 'items', 'parents', 'subpage', 'project'])('asks a %s request of my work once more after a 502', async (kind) => {
    const out = await fetchMine('tok', myWork, '2026-12-09', mineWith502(kind, 1))
    expect(out.items.map((i) => i.id)).toEqual(expect.arrayContaining(['I_12', 'I_30']))
  })

  it('gives up on my work when the second try fails too', async () => {
    const err = await rejection(fetchMine('tok', myWork, '2026-12-09', mineWith502('viewer', 2)))
    expect(err.status).toBe(502)
  })

  it('asks a search of my work GitHub finds too heavy again, smaller, and keeps that size', async () => {
    const pages: number[] = []
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      if (query.includes('viewer {')) return new Response(JSON.stringify({ data: { viewer: { login: 'me', name: null } } }))
      if (variables.q !== 'is:open assignee:@me') return new Response(JSON.stringify({ data: page([], null) }))
      pages.push(variables.first)
      if (variables.first > 50) return new Response(JSON.stringify({ data: null, errors: [{ type: 'RESOURCE_LIMITS_EXCEEDED', message: 'Too heavy' }] }))
      return new Response(JSON.stringify({ data: page([], variables.cursor ? null : 'c1') }))
    }) as unknown as typeof fetch
    await fetchMine('tok', myWork, '2026-12-09', f)
    expect(pages).toEqual([100, 50, 50])
    expect(SEARCH_QUERY).toContain('first: $first')
  })

  it('leaves out a project GitHub no longer gives, keeping the work on it', async () => {
    const serve = mineWith502('none', 0)
    const f = (async (url: string, init: RequestInit) => (
      init.body!.toString().includes('query Project(') ? new Response(JSON.stringify({ data: { node: null }, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve' }] }))
        : serve(url, init))) as unknown as typeof fetch
    const out = await fetchMine('tok', myWork, '2026-12-09', f)
    expect(out.items.map((i) => i.id)).toEqual(expect.arrayContaining(['I_12', 'I_30']))
    expect(out.projects).toEqual([])
  })

  it('asks GitHub for at most two things of the whole board at once', async () => {
    let running = 0
    let most = 0
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      if (!query.includes('items(first')) return new Response(JSON.stringify({ data: { node: { ...projectMeta.node, id: variables.id } } }))
      running++
      most = Math.max(most, running)
      await new Promise((r) => setTimeout(r, 5))
      running--
      return new Response(JSON.stringify({ data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } }))
    }) as unknown as typeof fetch
    await fetchBoard('tok', ['P_1', 'P_2', 'P_3', 'P_4'], '2026-12-09', 'me', f)
    expect(f).toHaveBeenCalledTimes(8)
    expect(most).toBe(2)
  })

  /** A project of these issues, each kind of request recorded; `heavy` says which batches GitHub refuses. */
  const project = (listed: object[], heavy: (ids: string[]) => boolean = () => false) => {
    const asked = { items: [] as string[][], parents: [] as string[][] }
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      const answer = (data: unknown) => new Response(JSON.stringify({ data }))
      if (query.includes('nodes(ids')) {
        asked[query.includes('query Items(') ? 'items' : 'parents'].push(variables.ids)
        if (heavy(variables.ids)) return new Response('', { status: 502, statusText: 'Bad Gateway' })
        return answer({ nodes: variables.ids.map((id: string) => ({ ...theirs, id, title: `Read ${id}`, parent: undefined, subIssues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } })) })
      }
      if (!query.includes('items(first')) return answer({ node: { ...projectMeta.node, id: variables.id } })
      return answer({ node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: variables.q === 'is:open' ? listed.map((content) => ({ content })) : [] } } })
    }) as unknown as typeof fetch
    return { f, asked }
  }
  const issue = (id: string, total = 0, parent: string | null = null) =>
    ({ __typename: 'Issue', id, subIssuesSummary: { total }, parent: parent ? { id: parent } : null })

  it('reads everything on the whole board once, by id, an issue with sub-issues along with them, and keeps the board\'s order', async () => {
    const { f, asked } = project([issue('I_1'), issue('I_2', 3), issue('I_3', 0, 'I_2'), issue('I_4', 0, 'I_far'), null as unknown as object, { __typename: 'DraftIssue' }])
    const { items } = await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', f)
    expect(asked.items).toEqual([['I_1', 'I_3', 'I_4']])
    expect(asked.parents).toEqual([['I_2', 'I_far']])
    expect(items.map((i) => [i.id, i.parentId])).toEqual(expect.arrayContaining([['I_1', null], ['I_2', null], ['I_3', 'I_2'], ['I_4', 'I_far']]))
    expect(items.filter((i) => i.id !== 'I_far').map((i) => i.id)).toEqual(['I_1', 'I_2', 'I_3', 'I_4'])
  })

  it('reads the whole board 25 items and 10 parents at a time, and fewer when GitHub finds that too heavy', async () => {
    const many = [...Array.from({ length: 30 }, (_, i) => issue(`I_${i}`)), ...Array.from({ length: 12 }, (_, i) => issue(`P_${i}`, 1))]
    const { f, asked } = project(many)
    await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', f)
    expect(asked.items.map((ids) => ids.length)).toEqual([25, 5])
    expect(asked.parents.map((ids) => ids.length)).toEqual([10, 2])
    const slow = project(many.slice(0, 20), (ids) => ids.length > 10)
    expect((await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', slow.f)).items).toHaveLength(20)
    expect(slow.asked.items.map((ids) => ids.length)).toEqual([20, 10, 10])
  })

  it('splits a batch of parents GitHub finds too heavy until each part passes', async () => {
    const parent = (id: string) => ({ ...theirs, id, subIssuesSummary: { total: 1 }, parent: null })
    const asked: string[][] = []
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string)
      if (query.includes('nodes(ids')) {
        asked.push(variables.ids)
        if (variables.ids.length > 1) return new Response(JSON.stringify({ data: null, errors: [{ type: 'RESOURCE_LIMITS_EXCEEDED', message: 'Resource limits for this query exceeded.' }] }))
        return new Response(JSON.stringify({ data: { nodes: [null] } }))
      }
      if (!query.includes('items(first')) return new Response(JSON.stringify({ data: { node: { ...projectMeta.node, id: variables.id } } }))
      const nodes = variables.q === 'is:open' ? ['I_a', 'I_b', 'I_c'].map((id) => ({ content: parent(id) })) : []
      return new Response(JSON.stringify({ data: { node: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } }))
    }) as unknown as typeof fetch
    await fetchBoard('tok', ['P_x'], '2026-12-09', 'me', f)
    expect(asked[0]).toHaveLength(3)
    expect(asked.filter((ids) => ids.length === 1).flat().sort()).toEqual(['I_a', 'I_b', 'I_c'])
  })

  it('fetches each project\'s open and recently closed items for the whole board, apart from my work', async () => {
    const mine = await run()
    expect(mine.calls.some((c) => c.kind === 'list')).toBe(false)

    const { out, calls } = await run(true)
    const asked = calls.filter((c) => c.kind === 'list').map((c) => c.vars.q)
    const projects = new Set(calls.filter((c) => c.kind === 'list').map((c) => c.vars.id))
    expect(asked).toHaveLength(projects.size * 2)
    expect(new Set(asked)).toEqual(new Set(['is:open', 'is:closed closed:>=2026-12-09']))
    // Their item carries no reason to be mine; a draft (no content) is skipped; my own work stays in items.
    expect(out.board!.find((i) => i.id === 'I_900')!.reasons).toEqual([])
    expect(out.items.some((i) => i.id === 'I_900')).toBe(false)
    expect(out.items.map((i) => i.id)).toEqual(mine.out.items.map((i) => i.id))
  })

  beforeEach(() => clearProjectCache())
  afterEach(() => vi.useRealTimers())

  it('keeps project metadata in memory for 30 minutes between refreshes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
    const projectCalls = (calls: { kind: string }[]) => calls.filter((c) => c.kind === 'project').length
    expect(projectCalls((await run()).calls)).toBe(2)
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0).getTime() + PROJECT_CACHE_MS - 1000)
    const cached = await run()
    expect(projectCalls(cached.calls)).toBe(0)
    expect(cached.out.projects.map((p) => p.id).sort()).toEqual(['PVT_kite1', 'PVT_ops2'])
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0).getTime() + PROJECT_CACHE_MS + 1000)
    expect(projectCalls((await run()).calls)).toBe(2)
    clearProjectCache()
    expect(projectCalls((await run()).calls)).toBe(2)
  })

  it('pages each search and fetches each project once', async () => {
    const { out, calls } = await run()
    expect(out.viewer).toBe('rowan-dev')
    expect(out.viewerName).toBe('Rowan de Vries')
    expect(calls.find((c) => c.kind === 'viewer')!.query).toMatch(/viewer \{ login name \}/)
    expect(calls.filter((c) => c.vars.q === 'is:open assignee:@me').map((c) => c.vars.cursor)).toEqual([null, 'c1'])
    expect(out.items.map((i) => i.id).sort()).toEqual(['I_12', 'I_20', 'I_30', 'I_5', 'PR_50'])
    expect(out.reviews.map((r) => r.pr.number)).toEqual([60, 61, 62, 63])
    const projectCalls = calls.filter((c) => c.kind === 'project').map((c) => c.vars.id)
    expect(projectCalls.sort()).toEqual(['PVT_kite1', 'PVT_ops2'])
    expect(out.projects.map((p) => p.id).sort()).toEqual(['PVT_kite1', 'PVT_ops2'])
  })

  it('lists every search first, then reads each item once, those I reviewed with the longer review list', async () => {
    const { calls } = await run()
    expect(calls.filter((c) => c.kind === 'search').every((c) => c.query === SEARCH_QUERY)).toBe(true)
    const idsOf = (query: string) => calls.filter((c) => c.query === query).flatMap((c) => c.vars.ids as string[])
    // PR_60 is asked of me again after I reviewed it: found by both searches, read once, with the longer list.
    expect(idsOf(REVIEWED_ITEMS_QUERY).sort()).toEqual(['PR_60', 'PR_61', 'PR_62', 'PR_63', 'PR_64', 'PR_65'])
    const all = [ITEMS_QUERY, REVIEWED_ITEMS_QUERY, PARENTS_QUERY].flatMap(idsOf)
    expect(new Set(all).size).toBe(all.length)
  })

  it('fetches sub-issues in one batch, only for parents', async () => {
    const { out, calls } = await run()
    const batches = calls.filter((c) => c.kind === 'parents')
    expect(batches).toHaveLength(1)
    expect((batches[0].vars.ids as string[]).sort()).toEqual(['I_30', 'I_5'])
    const item = (id: string) => out.items.find((i) => i.id === id)!
    expect(item('I_30').subIssues.map((s) => s.id)).toEqual(['I_31', 'I_32', 'I_33'])
    expect(item('I_30').subIssuesTotal).toBe(3)
    const pages = calls.filter((c) => c.kind === 'subpage')
    expect(pages.map((c) => [c.vars.id, c.vars.cursor])).toEqual([['I_30', 's1']])
    expect(item('I_12')).toMatchObject({ parentId: 'I_5', subIssues: [] })
    expect(item('I_5')).toMatchObject({ reasons: [], title: 'Sync rework' })
    expect(item('I_5').subIssues.map((s) => s.id)).toEqual(['I_12', 'I_13'])
  })
})
