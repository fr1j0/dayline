import { afterEach, describe, expect, it, vi } from 'vitest'
import { FINISHED_PAGING, REQUESTS_PAGING, fetchHistory, resolveRequests, weekRanges } from './history'
import { HISTORY_ISSUES_QUERY, HISTORY_MERGED_QUERY, HISTORY_OPEN_QUERY, HISTORY_REQUESTS_QUERY } from './queries'

const VIEWER = 'jo-park'
const day = (d: number, h = 10, m = 0) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`

const requested = (at: string, login = VIEWER) => ({ __typename: 'ReviewRequestedEvent', createdAt: at, requestedReviewer: login ? { login } : {} })
const removed = (at: string, login = VIEWER) => ({ __typename: 'ReviewRequestRemovedEvent', createdAt: at, requestedReviewer: { login } })
const review = (at: string, state = 'APPROVED', body = '', comments: { replyTo: { id: string } | null }[] = [], login = VIEWER) => ({
  __typename: 'PullRequestReview', submittedAt: at, state, body, author: { login }, comments: { nodes: comments },
})
const closed = (at: string) => ({ __typename: 'ClosedEvent', createdAt: at })
const merged = (at: string) => ({ __typename: 'MergedEvent', createdAt: at })

const pr = (timeline: unknown[], extra: object = {}) => ({
  __typename: 'PullRequest', number: 7, title: 'Tune the cache', url: 'https://github.com/acme/web/pull/7',
  repository: { nameWithOwner: 'acme/web' }, author: { login: 'sam-lee' }, timelineItems: { nodes: timeline }, ...extra,
})

describe('resolveRequests', () => {
  it('measures a request to the first counted review', () => {
    const out = resolveRequests(pr([requested(day(1, 10)), review(day(1, 13, 10))]), VIEWER)
    expect(out).toEqual([{
      url: 'https://github.com/acme/web/pull/7', repo: 'acme/web', number: 7, title: 'Tune the cache', author: 'sam-lee',
      requestedAt: day(1, 10), reviewedAt: day(1, 13, 10),
    }])
  })

  it('starts a new measurement on a re-request', () => {
    const out = resolveRequests(pr([
      requested(day(1)), review(day(1, 12), 'CHANGES_REQUESTED'), requested(day(2)), review(day(2, 15)),
    ]), VIEWER)
    expect(out.map((r) => [r.requestedAt, r.reviewedAt])).toEqual([[day(1), day(1, 12)], [day(2), day(2, 15)]])
  })

  it('does not let a "+1" thread reply end a measurement', () => {
    const reply = review(day(1, 11), 'COMMENTED', '', [{ replyTo: { id: 'C_1' } }])
    const out = resolveRequests(pr([requested(day(1)), reply, review(day(1, 14))]), VIEWER)
    expect(out).toHaveLength(1)
    expect(out[0].reviewedAt).toBe(day(1, 14))
  })

  it('counts a comment with a body, or a new thread, as a review', () => {
    expect(resolveRequests(pr([requested(day(1)), review(day(1, 11), 'COMMENTED', 'Looks odd')]), VIEWER)[0].reviewedAt).toBe(day(1, 11))
    expect(resolveRequests(pr([requested(day(1)), review(day(1, 12), 'COMMENTED', '', [{ replyTo: null }])]), VIEWER)[0].reviewedAt).toBe(day(1, 12))
  })

  it('counts a review that was dismissed later', () => {
    const out = resolveRequests(pr([requested(day(1)), review(day(1, 12), 'DISMISSED')]), VIEWER)
    expect(out.map((r) => [r.requestedAt, r.reviewedAt])).toEqual([[day(1), day(1, 12)]])
  })

  it('names a deleted author ghost, as GitHub does', () => {
    expect(resolveRequests(pr([requested(day(1))], { author: null }), VIEWER)[0].author).toBe('ghost')
  })

  it('drops a request removed before you reviewed, and one open when the PR closed', () => {
    expect(resolveRequests(pr([requested(day(1)), removed(day(1, 12))]), VIEWER)).toEqual([])
    expect(resolveRequests(pr([requested(day(1)), merged(day(2)), review(day(3))]), VIEWER)).toEqual([])
    expect(resolveRequests(pr([requested(day(1)), closed(day(2))]), VIEWER)).toEqual([])
  })

  it('keeps an unanswered request with reviewedAt null', () => {
    const out = resolveRequests(pr([requested(day(1))]), VIEWER)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ requestedAt: day(1), reviewedAt: null })
  })

  it('ignores requests to a team, and to other people', () => {
    expect(resolveRequests(pr([requested(day(1), ''), requested(day(1), 'ria-ng'), review(day(1, 12), 'APPROVED', '', [], 'ria-ng')]), VIEWER)).toEqual([])
  })

  it('reads the timeline in time order whatever order it came in', () => {
    const out = resolveRequests(pr([review(day(1, 13)), requested(day(1, 10))]), VIEWER)
    expect(out[0]).toMatchObject({ requestedAt: day(1, 10), reviewedAt: day(1, 13) })
  })
})

// A fake GitHub: each search kind answers from its own list, a page at a time, by cursor; merged pull
// requests by the range asked for, both ends included, as GitHub does.
interface Lists { merged?: unknown[]; issues?: unknown[]; reviewed?: unknown[]; requested?: unknown[]; open?: unknown[]; hasMore?: Set<string>; found?: Record<string, number> }
function fakeGithub(lists: Lists) {
  const calls: { kind: string; q: string; cursor: string | null; first: number }[] = []
  const impl = (async (_url: string, init: { body: string }) => {
    const { variables } = JSON.parse(init.body) as { variables: { q: string; cursor: string | null; first: number } }
    const q = variables.q
    const kind = q.includes('is:merged') ? 'merged' : q.includes('is:closed') ? 'issues' : q.includes('reviewed-by') ? 'reviewed'
      : q.includes('user-review-requested') ? 'requested' : 'open'
    calls.push({ kind, q, cursor: variables.cursor, first: variables.first })
    const [, from, to] = q.match(/merged:(\S+)\.\.(\S+)/) ?? []
    const all = ((lists[kind as keyof Lists] as unknown[] | undefined) ?? [])
      .filter((n) => !from || ((n as { mergedAt: string }).mergedAt >= from && (n as { mergedAt: string }).mergedAt <= to))
    const start = variables.cursor ? Number(variables.cursor) : 0
    const end = start + variables.first
    const more = end < all.length || (lists.hasMore?.has(kind) ?? false)
    const nodes = lists.hasMore?.has(kind) && end >= all.length ? all.slice(start) : all.slice(start, end)
    return new Response(JSON.stringify({ data: { search: { issueCount: lists.found?.[kind] ?? all.length, pageInfo: { hasNextPage: more, endCursor: String(end) }, nodes } } }), { status: 200 })
  }) as unknown as typeof fetch
  return { impl, calls }
}

const mergedPull = (n: number, mergedAt = day(2)) => ({
  __typename: 'PullRequest', createdAt: '2026-11-01T09:00:00Z', mergedAt, number: n, title: `Change ${n}`,
  url: `https://github.com/acme/web/pull/${n}`, repository: { nameWithOwner: 'acme/web' },
})

describe('weekRanges', () => {
  afterEach(() => { vi.unstubAllEnvs() })

  it('runs from the first day given, a Sunday as well as a Monday', () => {
    expect(weekRanges('2026-11-22')).toEqual([
      '2026-11-21T17:00:00Z..2026-11-28T16:59:59Z', '2026-11-28T17:00:00Z..2026-12-05T16:59:59Z', '2026-12-05T17:00:00Z..2026-12-12T16:59:59Z',
      '2026-12-12T17:00:00Z..2026-12-19T16:59:59Z', '2026-12-19T17:00:00Z..2026-12-26T16:59:59Z',
    ])
  })

  it('keeps to local midnights over a daylight saving change, an hour longer or shorter that week', () => {
    vi.stubEnv('TZ', 'America/New_York')
    // The zone took: summer and winter differ.
    expect([new Date(2026, 6, 1).getTimezoneOffset(), new Date(2026, 11, 1).getTimezoneOffset()]).toEqual([240, 300])
    // Clocks go back on Sunday 1 November: in the second of these weeks, and on the first day of a Sunday week.
    expect(weekRanges('2026-10-19').slice(0, 3)).toEqual([
      '2026-10-19T04:00:00Z..2026-10-26T03:59:59Z', '2026-10-26T04:00:00Z..2026-11-02T04:59:59Z', '2026-11-02T05:00:00Z..2026-11-09T04:59:59Z',
    ])
    expect(weekRanges('2026-10-25').slice(0, 2)).toEqual(['2026-10-25T04:00:00Z..2026-11-01T03:59:59Z', '2026-11-01T04:00:00Z..2026-11-08T04:59:59Z'])
    // And forward on Sunday 8 March.
    expect(weekRanges('2026-03-02').slice(0, 2)).toEqual(['2026-03-02T05:00:00Z..2026-03-09T03:59:59Z', '2026-03-09T04:00:00Z..2026-03-16T03:59:59Z'])
  })
})

describe('fetchHistory', () => {
  it('searches latest activity first: merged by local week, the rest from the day before the first day', async () => {
    const { impl, calls } = fakeGithub({})
    const out = await fetchHistory('tok', VIEWER, '2026-11-23', new Date('2026-12-21T09:00:00Z'), impl)
    // Midnight in Bangkok (the tests' zone) is 17:00 UTC the day before.
    expect(calls.filter((c) => c.kind === 'merged').map((c) => c.q)).toEqual([
      'is:pr author:@me is:merged merged:2026-11-22T17:00:00Z..2026-11-29T16:59:59Z sort:updated-desc',
      'is:pr author:@me is:merged merged:2026-11-29T17:00:00Z..2026-12-06T16:59:59Z sort:updated-desc',
      'is:pr author:@me is:merged merged:2026-12-06T17:00:00Z..2026-12-13T16:59:59Z sort:updated-desc',
      'is:pr author:@me is:merged merged:2026-12-13T17:00:00Z..2026-12-20T16:59:59Z sort:updated-desc',
      'is:pr author:@me is:merged merged:2026-12-20T17:00:00Z..2026-12-27T16:59:59Z sort:updated-desc',
    ])
    expect(Object.fromEntries(calls.filter((c) => c.kind !== 'merged').map((c) => [c.kind, c.q]))).toEqual({
      issues: 'is:issue assignee:@me is:closed closed:>=2026-11-22 sort:updated-desc',
      reviewed: 'is:pr reviewed-by:@me -author:@me updated:>=2026-11-22 sort:updated-desc',
      requested: 'is:pr is:open user-review-requested:@me -author:@me sort:updated-desc',
      open: 'is:pr author:@me is:open sort:updated-desc',
    })
    expect(out.since).toBe('2026-11-23')
  })

  it('asks for the login of every kind of requested reviewer that has one', () => {
    for (const type of ['User', 'Bot', 'Mannequin']) expect(HISTORY_OPEN_QUERY).toContain(`... on ${type} { login }`)
  })

  it('reads every week in full, however many merged in another', async () => {
    const list = [
      ...Array.from({ length: 143 }, (_, i) => mergedPull(i + 1, '2026-12-16T09:00:00Z')),
      ...Array.from({ length: 72 }, (_, i) => mergedPull(i + 500, '2026-11-24T09:00:00Z')),
    ]
    const { impl } = fakeGithub({ merged: list })
    const out = await fetchHistory('tok', VIEWER, '2026-11-23', new Date('2026-12-21T09:00:00Z'), impl)
    expect(out.merged.map((p) => p.number).sort((a, b) => a - b)).toEqual(list.map((p) => p.number))
    expect(out.truncated).toEqual({ merged: false, issues: false, requests: false, open: false })
    expect(out.fetchedAt).toBe('2026-12-21T09:00:00.000Z')
  })

  it('counts a pull request merged at the turn of a week once, even if two searches return it', async () => {
    const list = [mergedPull(1, '2026-11-29T16:59:59Z'), mergedPull(2, '2026-11-29T17:00:00Z')]
    const { impl } = fakeGithub({ merged: list })
    const out = await fetchHistory('tok', VIEWER, '2026-11-23', new Date(), impl)
    expect(out.merged.map((p) => p.number)).toEqual([1, 2])
    const overlapping = (async (url: string, init: { body: string }) => impl(url, {
      ...init, body: init.body.replace(/merged:[^. ]+\.\./, 'merged:2026-11-01T00:00:00Z..'),
    })) as typeof fetch
    expect((await fetchHistory('tok', VIEWER, '2026-11-23', new Date(), overlapping)).merged.map((p) => p.number)).toEqual([1, 2])
  })

  it('stops each search of finished work at ten pages of a hundred, and says which was cut', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => mergedPull(i + 1, '2026-12-16T09:00:00Z'))
    const read = async (merged: unknown[]) => {
      const { impl, calls } = fakeGithub({ merged })
      return { out: await fetchHistory('tok', VIEWER, '2026-11-23', new Date(), impl), calls: calls.filter((c) => c.kind === 'merged') }
    }
    expect(FINISHED_PAGING).toEqual({ first: 100, pages: 10 })
    const whole = await read(full)
    expect(whole.out.merged).toHaveLength(1000)
    expect(whole.out.truncated.merged).toBe(false)
    const cut = await read([...full, mergedPull(1001, '2026-12-16T09:00:00Z')])
    expect(cut.out.merged).toHaveLength(1000)
    expect(cut.out.truncated).toEqual({ merged: true, issues: false, requests: false, open: false })
    // Ten for the busy week, one for each of the four others.
    expect(cut.calls).toHaveLength(14)
    expect(cut.calls.every((c) => c.first === 100)).toBe(true)
  })

  it('reads closed issues to ten pages of a hundred', async () => {
    const issues = Array.from({ length: 1001 }, (_, i) => ({
      __typename: 'Issue', closedAt: day(3), stateReason: 'COMPLETED', url: `https://github.com/acme/web/issues/${i}`, closedByPullRequestsReferences: { nodes: [] },
    }))
    const { impl, calls } = fakeGithub({ issues })
    const out = await fetchHistory('tok', VIEWER, '2026-11-23', new Date(), impl)
    expect(out.closedIssues).toHaveLength(1000)
    expect(calls.filter((c) => c.kind === 'issues').map((c) => c.first)).toEqual(Array(10).fill(100))
    expect(out.truncated).toEqual({ merged: false, issues: true, requests: false, open: false })
  })

  it('says a list was cut when GitHub found more than it gave, even with no next page', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => mergedPull(i + 1, '2026-12-16T09:00:00Z'))
    const { impl } = fakeGithub({ merged: full, found: { merged: 1240 } })
    const out = await fetchHistory('tok', VIEWER, '2026-11-23', new Date(), impl)
    expect(out.merged).toHaveLength(1000)
    expect(out.truncated).toEqual({ merged: true, issues: false, requests: false, open: false })
    for (const query of [HISTORY_MERGED_QUERY, HISTORY_ISSUES_QUERY, HISTORY_REQUESTS_QUERY, HISTORY_OPEN_QUERY]) expect(query).toContain('issueCount')
  })

  it('says the open pull requests were cut after a hundred', async () => {
    const open = Array.from({ length: 101 }, (_, i) => ({ ...mergedPull(i + 1), updatedAt: day(6) }))
    const read = async (list: unknown[]) => fetchHistory('tok', VIEWER, '2026-11-23', new Date(), fakeGithub({ open: list }).impl)
    const cut = await read(open)
    expect(cut.openPulls).toHaveLength(100)
    expect(cut.truncated.open).toBe(true)
    expect((await read(open.slice(1))).truncated.open).toBe(false)
  })

  it('asks for no further page of any search once one has failed', async () => {
    const { impl, calls } = fakeGithub({ merged: Array.from({ length: 1000 }, (_, i) => mergedPull(i + 1, '2026-12-16T09:00:00Z')) })
    const failing = (async (url: string, init: { body: string }) => (
      init.body.includes('is:closed') ? new Response('', { status: 502 }) : impl(url, init)
    )) as typeof fetch
    await expect(fetchHistory('tok', VIEWER, '2026-11-23', new Date(), failing)).rejects.toThrow('502')
    await new Promise((r) => setTimeout(r, 20))
    // At most the page already on its way when the failure landed, of the ten there are.
    expect(calls.filter((c) => c.kind === 'merged' && c.cursor !== null).length).toBeLessThanOrEqual(1)
  })

  it('reads the request searches in smaller pages, open requests only, and cuts them at four pages', async () => {
    const list = Array.from({ length: 101 }, (_, i) => pr([requested(day(1))], { number: i + 1, url: `https://github.com/acme/web/pull/${i + 1}` }))
    const { impl, calls } = fakeGithub({ requested: list })
    const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), impl)
    expect(REQUESTS_PAGING).toEqual({ first: 25, pages: 4 })
    expect(calls.filter((c) => c.kind === 'requested').map((c) => c.first)).toEqual([25, 25, 25, 25])
    expect(out.requests).toHaveLength(100)
    expect(out.truncated.requests).toBe(true)
  })

  it('maps closed issues, their reasons and the pull requests that closed them', async () => {
    const { impl } = fakeGithub({
      issues: [
        { __typename: 'Issue', closedAt: day(3), stateReason: 'NOT_PLANNED', url: 'https://github.com/acme/web/issues/4', closedByPullRequestsReferences: { nodes: [] } },
        { __typename: 'Issue', closedAt: day(4), stateReason: 'COMPLETED', url: 'https://github.com/acme/web/issues/5', closedByPullRequestsReferences: { nodes: [{ url: 'https://github.com/acme/web/pull/9' }] } },
      ],
    })
    const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), impl)
    expect(out.closedIssues).toEqual([
      { url: 'https://github.com/acme/web/issues/4', closedAt: day(3), closedReason: 'not_planned', pullUrls: [] },
      { url: 'https://github.com/acme/web/issues/5', closedAt: day(4), closedReason: 'completed', pullUrls: ['https://github.com/acme/web/pull/9'] },
    ])
  })

  it('merges the two request searches by URL', async () => {
    const both = pr([requested(day(1)), review(day(1, 12))])
    const onlyRequested = pr([requested(day(2))], { number: 8, url: 'https://github.com/acme/web/pull/8' })
    const { impl } = fakeGithub({ reviewed: [both], requested: [both, onlyRequested] })
    const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), impl)
    expect(out.requests.map((r) => [r.number, r.reviewedAt])).toEqual([[7, day(1, 12)], [8, null]])
  })

  it('maps open pull requests with checks, decision and requested reviewers', async () => {
    const { impl } = fakeGithub({
      open: [{
        __typename: 'PullRequest', createdAt: day(5), updatedAt: day(6), additions: 40, deletions: 3, isDraft: false,
        reviewDecision: 'REVIEW_REQUIRED', number: 11, title: 'Add retries', url: 'https://github.com/acme/web/pull/11',
        repository: { nameWithOwner: 'acme/web' },
        commits: { nodes: [{ commit: { committedDate: day(5), statusCheckRollup: { state: 'FAILURE' } } }] },
        reviewRequests: { nodes: [{ requestedReviewer: { login: 'tom-ek' } }, { requestedReviewer: { name: 'platform' } }, { requestedReviewer: {} }] },
      }],
    })
    const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), impl)
    expect(out.openPulls).toEqual([{
      url: 'https://github.com/acme/web/pull/11', repo: 'acme/web', number: 11, title: 'Add retries', createdAt: day(5), updatedAt: day(6),
      additions: 40, deletions: 3, isDraft: false, checks: 'fail', reviewDecision: 'review_required', requestedReviewers: ['tom-ek', 'platform'],
    }])
  })
})
