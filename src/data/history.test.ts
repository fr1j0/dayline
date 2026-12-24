import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryPart, ReadProgress } from './reads'
import { FINISHED_PAGING, REQUESTS_PAGING, WAITING_PAGING, fetchHistory, resolveRequests, waitingRequest, weekRanges } from './history'
import { HISTORY_ISSUES_QUERY, HISTORY_MERGED_QUERY, HISTORY_OPEN_QUERY, HISTORY_REQUESTS_QUERY, HISTORY_WAITING_QUERY } from './queries'

const VIEWER = 'jo-park'
const day = (d: number, h = 10, m = 0) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`

const requested = (at: string, login = VIEWER) => ({ __typename: 'ReviewRequestedEvent', createdAt: at, requestedReviewer: login ? { login } : {} })
const removed = (at: string, login = VIEWER) => ({ __typename: 'ReviewRequestRemovedEvent', createdAt: at, requestedReviewer: { login } })
const teamAsked = (at: string, slug: string) => ({ __typename: 'ReviewRequestedEvent', createdAt: at, requestedReviewer: { slug } })
const teamRemoved = (at: string, slug: string) => ({ __typename: 'ReviewRequestRemovedEvent', createdAt: at, requestedReviewer: { slug } })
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
      requestedAt: day(1, 10), reviewedAt: day(1, 13, 10), byName: true, teams: [],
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
    expect(resolveRequests(pr([requested(day(1)), review(day(2))], { author: null }), VIEWER)[0].author).toBe('ghost')
  })

  it('drops a request removed before you reviewed, and one open when the PR closed', () => {
    expect(resolveRequests(pr([requested(day(1)), removed(day(1, 12))]), VIEWER)).toEqual([])
    expect(resolveRequests(pr([requested(day(1)), merged(day(2)), review(day(3))]), VIEWER)).toEqual([])
    expect(resolveRequests(pr([requested(day(1)), closed(day(2))]), VIEWER)).toEqual([])
  })

  it('leaves an unanswered request to the search for what waits', () => {
    expect(resolveRequests(pr([requested(day(1))]), VIEWER)).toEqual([])
    expect(resolveRequests(pr([requested(day(1)), review(day(1, 12)), requested(day(2))]), VIEWER)).toHaveLength(1)
  })

  it('ignores requests to other people, and a review nobody asked for', () => {
    expect(resolveRequests(pr([requested(day(1), 'ria-ng'), review(day(1, 12), 'APPROVED', '', [], 'ria-ng')]), VIEWER)).toEqual([])
    expect(resolveRequests(pr([review(day(1, 12))]), VIEWER)).toEqual([])
  })

  const MINE = new Set(['acme/web-owners', 'acme/platform'])
  const answered = (timeline: unknown[], teams: Set<string> | null = MINE) => (
    resolveRequests(pr(timeline), VIEWER, teams).map((r) => [r.requestedAt, r.reviewedAt, r.byName, r.teams]))

  it("measures a request to one of your teams, from the earliest one still open", () => {
    expect(answered([teamAsked(day(1), 'web-owners'), review(day(1, 12))])).toEqual([[day(1), day(1, 12), false, ['acme/web-owners']]])
    expect(answered([teamAsked(day(1), 'platform'), teamAsked(day(2), 'web-owners'), review(day(3))])).toEqual([[day(1), day(3), false, ['acme/platform', 'acme/web-owners']]])
    // Asked by name too: yours by name, from the team's earlier request.
    expect(answered([teamAsked(day(1), 'platform'), requested(day(2)), review(day(3))])).toEqual([[day(1), day(3), true, []]])
  })

  it('starts again on a team request made after your review, and forgets a team that was taken off', () => {
    expect(answered([teamAsked(day(1), 'platform'), review(day(2)), teamAsked(day(3), 'platform'), review(day(4))]).map((r) => r.slice(0, 2))).toEqual([[day(1), day(2)], [day(3), day(4)]])
    expect(answered([teamAsked(day(1), 'platform'), teamRemoved(day(2), 'platform'), review(day(3))])).toEqual([])
    expect(answered([teamAsked(day(1), 'platform'), teamAsked(day(2), 'web-owners'), teamRemoved(day(2, 12), 'platform'), review(day(3))])).toEqual([[day(2), day(3), false, ['acme/web-owners']]])
  })

  it("counts only your own teams' requests when they are known, any team's when not", () => {
    expect(answered([teamAsked(day(1), 'design'), review(day(2))])).toEqual([])
    expect(answered([teamAsked(day(1), 'design'), review(day(2))], null)).toEqual([[day(1), day(2), false, ['acme/design']]])
  })

  it('reads the timeline in time order whatever order it came in', () => {
    const out = resolveRequests(pr([review(day(1, 13)), requested(day(1, 10))]), VIEWER)
    expect(out[0]).toMatchObject({ requestedAt: day(1, 10), reviewedAt: day(1, 13) })
  })
})

describe('waitingRequest', () => {
  const MINE = new Set(['acme/web-owners', 'acme/platform'])
  const waiting = (reviewers: object[], timeline: unknown[], teams: Set<string> | null = MINE, { cut = false, reviewed = 0 } = {}) => {
    const reviewRequests = { pageInfo: { hasNextPage: cut }, nodes: reviewers.map((requestedReviewer) => ({ requestedReviewer })) }
    const r = waitingRequest(pr(timeline, { createdAt: day(1, 0), reviewRequests }), VIEWER, teams, reviewed)
    if (r === null) return null
    expect(r.reviewedAt).toBeNull()
    return [r.requestedAt, r.byName, r.teams]
  }
  const me = { login: 'Jo-Park' }
  const team = (slug: string) => ({ slug })

  it('counts from the latest request to you by name, whatever teams are asked too', () => {
    expect(waiting([me], [requested(day(1)), requested(day(3)), requested(day(4), 'ria-ng')])).toEqual([day(3), true, []])
    expect(waiting([team('platform'), me], [teamAsked(day(1), 'platform'), requested(day(2))])).toEqual([day(2), true, []])
  })

  it('lists each of your teams asked now, from the earliest of their latest requests', () => {
    expect(waiting([team('platform')], [teamAsked(day(1), 'platform'), teamAsked(day(3), 'platform')])).toEqual([day(3), false, ['acme/platform']])
    expect(waiting([team('platform'), team('web-owners'), team('design')], [
      teamAsked(day(1), 'design'), teamAsked(day(1, 12), 'platform'), teamAsked(day(2), 'web-owners'), teamAsked(day(3), 'platform'),
    ])).toEqual([day(2), false, ['acme/platform', 'acme/web-owners']])
    // One no longer asked says nothing about since when you are.
    expect(waiting([team('web-owners')], [teamAsked(day(1), 'platform'), teamRemoved(day(1, 12), 'platform'), teamAsked(day(2), 'web-owners')])).toEqual([day(2), false, ['acme/web-owners']])
  })

  it('counts from the opening when the timeline does not say', () => {
    expect(waiting([team('platform')], [])).toEqual([day(1, 0), false, ['acme/platform']])
    expect(waiting([me], [])).toEqual([day(1, 0), true, []])
  })

  it('keeps one asked of a team above yours, under the name asked, and any team when yours are not known', () => {
    expect(waiting([team('everyone')], [teamAsked(day(2), 'everyone')])).toEqual([day(2), false, ['acme/everyone']])
    expect(waiting([team('platform'), team('design')], [teamAsked(day(2), 'design')], null)).toEqual([day(2), false, ['acme/platform', 'acme/design']])
  })

  it('counts a team GitHub will not name as a team', () => {
    const unnamed = { __typename: 'Team' }
    const event = { __typename: 'ReviewRequestedEvent', createdAt: day(2), requestedReviewer: unnamed }
    expect(waiting([unnamed, { __typename: 'User', login: 'ria-ng' }], [event, requested(day(3), 'ria-ng')], null)).toEqual([day(2), false, ['team']])
    // Not even what it is: the search found it, and not by your name.
    expect(waiting([{}], [], null)).toEqual([day(1, 0), false, ['team']])
    expect(resolveRequests(pr([event, review(day(3))]), VIEWER, null)).toMatchObject([{ requestedAt: day(2), byName: false, teams: ['team'] }])
  })

  it('counts teams GitHub will not name one by one: taking one off leaves the other', () => {
    const unnamed = { __typename: 'Team' }
    const event = (type: string, at: string) => ({ __typename: type, createdAt: at, requestedReviewer: unnamed })
    const events = [event('ReviewRequestedEvent', day(1)), event('ReviewRequestedEvent', day(1, 12)), event('ReviewRequestRemovedEvent', day(2))]
    expect(resolveRequests(pr([...events, review(day(3))]), VIEWER, null)).toMatchObject([{ requestedAt: day(1), reviewedAt: day(3), teams: ['team'] }])
    expect(resolveRequests(pr([...events, event('ReviewRequestRemovedEvent', day(2, 12)), review(day(3))]), VIEWER, null)).toEqual([])
    expect(waiting([unnamed], events, null)).toEqual([day(1), false, ['team']])
    expect(waiting([unnamed, unnamed], events.slice(0, 2), null)).toEqual([day(1), false, ['team']])
    expect(waiting([unnamed], events, null, { cut: true })).toEqual([day(1), false, ['team']])
  })

  it('looks in the timeline for you and your teams when the list of reviewers was cut', () => {
    const others = Array.from({ length: 100 }, (_, i) => ({ login: `someone-${i}` }))
    const cut = { cut: true }
    expect(waiting(others, [requested(day(2)), teamAsked(day(3), 'platform')], MINE, cut)).toEqual([day(2), true, []])
    expect(waiting([...others, team('design')], [teamAsked(day(2), 'design'), teamAsked(day(3), 'platform')], MINE, cut)).toEqual([day(3), false, ['acme/platform']])
    // Somebody else's team is never yours for being the one that shows.
    expect(waiting([...others, team('design')], [teamAsked(day(2), 'design')], MINE, cut)).toEqual([day(1, 0), false, ['team']])
    expect(waiting([...others, team('platform')], [teamAsked(day(2), 'platform'), teamRemoved(day(2, 12), 'web-owners')], MINE, cut)).toEqual([day(2), false, ['acme/platform']])
    // One taken off since is not one that waits.
    expect(waiting(others, [teamAsked(day(2), 'web-owners'), teamRemoved(day(2, 12), 'web-owners'), teamAsked(day(3), 'platform')], MINE, cut)).toEqual([day(3), false, ['acme/platform']])
    // Your teams not known: you by name are looked for all the same.
    expect(waiting([...others, team('design')], [teamAsked(day(2), 'design'), requested(day(3))], null, cut)).toEqual([day(3), true, []])
  })

  it('counts only from requests made after your last review, and is none without one', () => {
    const both = [team('platform'), team('web-owners')]
    const asked = [teamAsked(day(1), 'platform'), teamAsked(day(1), 'web-owners')]
    const reviewed = { reviewed: Date.parse(day(2)) }
    expect(waiting(both, [...asked, teamAsked(day(3), 'platform')], MINE, reviewed)).toEqual([day(3), false, ['acme/platform', 'acme/web-owners']])
    expect(waiting(both, asked, MINE, reviewed)).toBeNull()
    expect(waiting(both, [...asked, teamAsked(day(2), 'platform')], MINE, reviewed)).toBeNull()
    expect(waiting(both, [], MINE, reviewed)).toBeNull()
  })
})

// A fake GitHub: each search kind answers from its own list, a page at a time, by cursor; merged pull
// requests by the range asked for, both ends included, as GitHub does.
interface Lists { merged?: unknown[]; issues?: unknown[]; reviewed?: unknown[]; requested?: unknown[]; open?: unknown[]; hasMore?: Set<string>; found?: Record<string, number>; orgs?: unknown; noTeamScope?: Set<string> }
const NO_ORG_SCOPE = { data: null, errors: [{ type: 'INSUFFICIENT_SCOPES', message: "The 'slug' field requires one of the following scopes: ['read:org', 'read:discussion'], but your token has only been granted the: ['read:project', 'repo'] scopes." }] }
function fakeGithub(lists: Lists) {
  const calls: { kind: string; q: string; cursor: string | null; first: number; teams: boolean }[] = []
  const impl = (async (_url: string, init: { body: string }) => {
    const { variables } = JSON.parse(init.body) as { variables: { q?: string; cursor: string | null; first: number } }
    // The one request without a search: your organisations and your teams in them.
    if (variables.q === undefined) return new Response(JSON.stringify(typeof lists.orgs === 'function' ? lists.orgs(variables) : { data: { viewer: { organizations: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } }), { status: 200 })
    const q = variables.q
    const kind = q.includes('is:merged') ? 'merged' : q.includes('is:closed') ? 'issues' : q.includes('reviewed-by') ? 'reviewed'
      : q.includes('review-requested') ? 'requested' : 'open'
    const teams = init.body.includes('on Team')
    calls.push({ kind, q, cursor: variables.cursor, first: variables.first, teams })
    if (teams && lists.noTeamScope?.has(kind)) return new Response(JSON.stringify(NO_ORG_SCOPE), { status: 200 })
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
      requested: 'is:pr is:open review-requested:@me -author:@me sort:updated-desc',
      open: 'is:pr author:@me is:open sort:updated-desc',
    })
    expect(out.since).toBe('2026-11-23')
  })

  it('tells how far it is with every answer, a page that follows and your teams too', async () => {
    const said: ReadProgress[] = []
    const { impl } = fakeGithub({ merged: Array.from({ length: 101 }, (_, i) => mergedPull(i + 1)) })
    await fetchHistory('tok', VIEWER, '2026-11-23', new Date('2026-12-21T09:00:00Z'), impl, (p) => said.push(p))
    // Five weeks, one with a second page, four other searches and your teams.
    expect(said).toHaveLength(11)
    expect(said[said.length - 1]).toEqual({ part: 1, waiting: [] })
  })

  it('hands over each part as soon as all of it is read, the same as in the end', async () => {
    const parts: HistoryPart[] = []
    const { impl } = fakeGithub({ merged: [mergedPull(1)] })
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    const slow = (async (url: string, init: { body: string }) => {
      if (init.body.includes('is:closed')) await held
      return impl(url, init)
    }) as typeof fetch
    const read = fetchHistory('tok', VIEWER, '2026-11-23', new Date(), slow, undefined, (p) => parts.push(p))
    await vi.waitFor(() => expect(parts).toHaveLength(2))
    // Merged pull requests wait for the issues they close: counted without them they would count twice.
    expect(parts.map((p) => Object.keys(p.lists)).flat().sort()).toEqual(['openPulls', 'requests'])
    release()
    const out = await read
    expect(parts).toHaveLength(3)
    expect(parts[2].lists).toEqual({ merged: out.merged, closedIssues: out.closedIssues })
    expect(Object.assign({}, ...parts.map((p) => p.truncated))).toEqual(out.truncated)
  })

  it('hands over nothing more once a search has failed', async () => {
    const parts: HistoryPart[] = []
    const { impl } = fakeGithub({ merged: Array.from({ length: 300 }, (_, i) => mergedPull(i + 1, '2026-12-16T09:00:00Z')) })
    const failing = (async (url: string, init: { body: string }) => (
      init.body.includes('is:open') ? new Response('', { status: 502 }) : impl(url, init)
    )) as typeof fetch
    await expect(fetchHistory('tok', VIEWER, '2026-11-23', new Date(), failing, undefined, (p) => parts.push(p))).rejects.toThrow('502')
    await new Promise((r) => setTimeout(r, 20))
    expect(parts).toEqual([])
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
    expect(out.truncated).toEqual({ merged: false, issues: false, requests: false, waiting: false, open: false })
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
    expect(cut.out.truncated).toEqual({ merged: true, issues: false, requests: false, waiting: false, open: false })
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
    expect(out.truncated).toEqual({ merged: false, issues: true, requests: false, waiting: false, open: false })
  })

  it('says a list was cut when GitHub found more than it gave, even with no next page', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => mergedPull(i + 1, '2026-12-16T09:00:00Z'))
    const { impl } = fakeGithub({ merged: full, found: { merged: 1240 } })
    const out = await fetchHistory('tok', VIEWER, '2026-11-23', new Date(), impl)
    expect(out.merged).toHaveLength(1000)
    expect(out.truncated).toEqual({ merged: true, issues: false, requests: false, waiting: false, open: false })
    for (const query of [HISTORY_MERGED_QUERY, HISTORY_ISSUES_QUERY, HISTORY_REQUESTS_QUERY, HISTORY_WAITING_QUERY, HISTORY_OPEN_QUERY]) expect(query).toContain('issueCount')
  })

  it('says the open pull requests were cut after a hundred', async () => {
    const open = Array.from({ length: 101 }, (_, i) => ({ ...mergedPull(i + 1) }))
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

  const waits = (n: number, slug: string, over: object = {}) => pr([teamAsked(day(2), slug)], {
    number: n, url: `https://github.com/acme/web/pull/${n}`, createdAt: day(1), reviewRequests: { nodes: [{ requestedReviewer: { slug } }] }, ...over,
  })

  it('reads what you reviewed in small pages, four at most, and what waits in pages of a hundred, five at most', async () => {
    expect([REQUESTS_PAGING, WAITING_PAGING]).toEqual([{ first: 25, pages: 4 }, { first: 100, pages: 5 }])
    const read = async (lists: Lists) => {
      const { impl, calls } = fakeGithub(lists)
      return { out: await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), impl), calls }
    }
    const reviewed = Array.from({ length: 101 }, (_, i) => pr([requested(day(1)), review(day(2))], { number: i + 1, url: `https://github.com/acme/web/pull/${i + 1}` }))
    const one = await read({ reviewed })
    expect(one.calls.filter((c) => c.kind === 'reviewed').map((c) => c.first)).toEqual([25, 25, 25, 25])
    expect(one.out.requests).toHaveLength(100)
    expect(one.out.truncated).toMatchObject({ requests: true, waiting: false })
    const requestedList = Array.from({ length: 501 }, (_, i) => waits(i + 1, 'platform'))
    const two = await read({ requested: requestedList })
    expect(two.calls.filter((c) => c.kind === 'requested').map((c) => c.first)).toEqual([100, 100, 100, 100, 100])
    expect(two.out.requests).toHaveLength(500)
    expect(two.out.truncated).toMatchObject({ requests: false, waiting: true })
    expect((await read({ requested: requestedList.slice(1) })).out.truncated.waiting).toBe(false)
  })

  const org = (login: string, slugs: string[], endCursor: string | null = null) => ({ login, teams: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes: slugs.map((slug) => ({ slug })) } })
  const orgs = (nodes: unknown[], endCursor: string | null = null) => ({ data: { viewer: { organizations: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } } } })
  const asked = async (list: unknown[], answer: ((v: Record<string, unknown>) => unknown) | undefined, reviewed: unknown[] = []) => {
    const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), fakeGithub({ requested: list, reviewed, orgs: answer }).impl)
    return out.requests.map((r) => [r.number, r.reviewedAt, r.teams])
  }

  it('keeps the requests to your own teams, each organisation its own', async () => {
    const both = pr([teamAsked(day(1), 'platform'), teamAsked(day(1), 'design')], {
      createdAt: day(1), reviewRequests: { nodes: [{ requestedReviewer: { slug: 'platform' } }, { requestedReviewer: { slug: 'design' } }] },
    })
    // The same slug in another organisation is another team.
    const reviewed = [pr([teamAsked(day(1), 'design'), review(day(2))], { number: 9, url: 'u9' })]
    expect(await asked([both], () => orgs([org('acme', ['platform']), org('other', ['design'])]), reviewed)).toEqual([[7, null, ['acme/platform']]])
  })

  it('reads all your teams and organisations, past the first page of either', async () => {
    const answer = (v: Record<string, unknown>) => {
      if (v.org === 'acme') return { data: { organization: { teams: org('acme', ['web-owners']).teams } } }
      return v.cursor === 'o2' ? orgs([org('acme-labs', ['docs'])]) : orgs([org('acme', ['platform'], 't2')], 'o2')
    }
    const labs = waits(3, 'docs', { repository: { nameWithOwner: 'acme-labs/site' } })
    const reviewed = [pr([teamAsked(day(1), 'web-owners'), review(day(2))], { number: 9, url: 'u9' }), pr([teamAsked(day(1), 'docs'), review(day(2))], { number: 10, url: 'u10' })]
    expect(await asked([labs], answer, reviewed)).toEqual([[9, day(2), ['acme/web-owners']], [3, null, ['acme-labs/docs']]])
  })

  it('reads everything with a token that may not read teams, each search asking again without their names', async () => {
    const team = { __typename: 'Team' }
    const event = (at: string) => ({ __typename: 'ReviewRequestedEvent', createdAt: at, requestedReviewer: team })
    const wait = pr([event(day(2))], { createdAt: day(1), reviewRequests: { nodes: [{ requestedReviewer: team }] } })
    const { impl, calls } = fakeGithub({
      orgs: () => NO_ORG_SCOPE, noTeamScope: new Set(['reviewed', 'requested', 'open']),
      reviewed: Array.from({ length: 30 }, (_, i) => pr([event(day(1)), review(day(2))], { number: 100 + i, url: `u${i}` })), requested: [wait],
      open: [{ ...mergedPull(5), reviewRequests: { nodes: [{ requestedReviewer: team }] } }],
    })
    const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), impl)
    expect(out.requests).toHaveLength(31)
    expect(out.requests.every((r) => !r.byName && r.teams.join() === 'team')).toBe(true)
    expect(out.openPulls[0].requestedReviewers).toEqual(['a team'])
    // Once with the names, then without them to the end of the search.
    for (const [kind, asked] of [['reviewed', [true, false, false]], ['requested', [true, false]], ['open', [true, false]]] as const) {
      expect(calls.filter((c) => c.kind === kind).map((c) => c.teams), kind).toEqual(asked)
    }
  })

  it('fails as before on a scope the searches need for more than teams', async () => {
    const failing = (async () => new Response(JSON.stringify(NO_ORG_SCOPE), { status: 200 })) as unknown as typeof fetch
    await expect(fetchHistory('tok', VIEWER, '2026-11-16', new Date(), failing)).rejects.toThrow('read:org')
  })

  it('asks for a hundred reviewers and whether there are more', () => {
    for (const query of [HISTORY_WAITING_QUERY, HISTORY_OPEN_QUERY]) expect(query).toContain('reviewRequests(first: 100)')
    expect(HISTORY_WAITING_QUERY).toMatch(/reviewRequests\(first: 100\) \{ pageInfo \{ hasNextPage \}/)
  })

  it('reads your teams once more when they fail for a moment, then does without', async () => {
    const read = async (answers: unknown[]) => {
      let asked = 0
      const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), fakeGithub({ requested: [waits(3, 'design'), waits(4, 'platform')], orgs: () => answers[asked++] ?? answers[answers.length - 1] }).impl)
      return { asked, teams: out.requests.map((r) => r.teams) }
    }
    const broken = { errors: [{ message: 'Something went wrong' }] }
    expect(await read([broken, orgs([org('acme', ['platform'])])])).toEqual({ asked: 2, teams: [['acme/design'], ['acme/platform']] })
    expect(await read([broken])).toEqual({ asked: 2, teams: [['acme/design'], ['acme/platform']] })
    // What asking again will not change is asked once, and kept.
    expect(await read([NO_ORG_SCOPE])).toMatchObject({ asked: 1 })
    expect(await read([{ ...orgs([null]), errors: [{ type: 'FORBIDDEN', message: 'SAML' }] }])).toMatchObject({ asked: 1 })
  })

  it('lists nothing you reviewed since it was asked, though of a team not known as yours', async () => {
    const reviewRequests = { nodes: [{ requestedReviewer: { slug: 'everyone' } }] }
    const list = (...later: unknown[]) => [pr([teamAsked(day(1), 'everyone'), review(day(2)), ...later], { createdAt: day(1), reviewRequests })]
    const mine = () => orgs([org('acme', ['platform'])])
    expect(await asked(list(), mine, list())).toEqual([])
    expect(await asked(list(teamAsked(day(3), 'everyone')), mine, list(teamAsked(day(3), 'everyone')))).toEqual([[7, null, ['acme/everyone']]])
  })

  it('keeps a request made again to one team while another is still listed from before your review', async () => {
    const reviewRequests = { nodes: ['platform', 'web-owners'].map((slug) => ({ requestedReviewer: { slug } })) }
    const list = [pr([teamAsked(day(1), 'platform'), teamAsked(day(1), 'web-owners'), review(day(2)), teamAsked(day(3), 'platform')], { createdAt: day(1), reviewRequests })]
    expect(await asked(list, () => orgs([org('acme', ['platform', 'web-owners'])]), list)).toEqual([
      [7, day(2), ['acme/platform', 'acme/web-owners']], [7, null, ['acme/platform', 'acme/web-owners']],
    ])
  })

  it.each([
    ['the scope is missing', () => ({ errors: [{ type: 'INSUFFICIENT_SCOPES', message: "requires one of the following scopes: ['read:org']" }] })],
    ['an organisation answers nothing', () => ({ ...orgs([null, org('acme', ['platform'])]), errors: [{ type: 'FORBIDDEN', message: 'SAML' }] })],
    ['its teams are withheld', () => ({ ...orgs([{ login: 'acme', teams: null }]), errors: [{ type: 'FORBIDDEN', message: 'no' }] })],
    ['it breaks', () => ({ data: null })],
  ])('still reads the history, any team counting, when %s', async (_, answer) => {
    const reviewed = [pr([teamAsked(day(1), 'design'), review(day(2))], { number: 9, url: 'u9' })]
    expect(await asked([waits(3, 'platform')], answer, reviewed)).toEqual([[9, day(2), ['acme/design']], [3, null, ['acme/platform']]])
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

  it('takes answers from one search and what waits from the other, never the same request twice', async () => {
    const open = { createdAt: day(1), reviewRequests: { nodes: [{ requestedReviewer: { slug: 'platform' } }] } }
    // Answered, and asked again since: two requests.
    const again = pr([teamAsked(day(1), 'platform'), review(day(1, 12)), teamAsked(day(2), 'platform')], open)
    const unknown = () => ({ data: null })
    expect(await asked([again], unknown, [again])).toEqual([[7, day(1, 12), ['acme/platform']], [7, null, ['acme/platform']]])
    // Answered, and still listed as waiting: the one request, answered.
    const stale = pr([teamAsked(day(1), 'platform'), review(day(1, 12))], open)
    expect(await asked([stale], unknown, [stale])).toEqual([[7, day(1, 12), ['acme/platform']]])
    // A teammate answered: GitHub no longer lists it, and nothing waits.
    expect(await asked([], unknown, [])).toEqual([])
  })

  it('maps open pull requests with checks, decision and requested reviewers', async () => {
    const { impl } = fakeGithub({
      open: [{
        __typename: 'PullRequest', createdAt: day(5), additions: 40, deletions: 3, isDraft: false,
        reviewDecision: 'REVIEW_REQUIRED', number: 11, title: 'Add retries', url: 'https://github.com/acme/web/pull/11',
        repository: { nameWithOwner: 'acme/web' },
        commits: { nodes: [{ commit: { committedDate: day(5), statusCheckRollup: { state: 'FAILURE' } } }] },
        reviewRequests: { nodes: [{ requestedReviewer: { login: 'tom-ek' } }, { requestedReviewer: { name: 'platform' } }, { requestedReviewer: {} }] },
      }],
    })
    const out = await fetchHistory('tok', VIEWER, '2026-11-16', new Date(), impl)
    expect(out.openPulls).toEqual([{
      url: 'https://github.com/acme/web/pull/11', repo: 'acme/web', number: 11, title: 'Add retries', createdAt: day(5),
      additions: 40, deletions: 3, isDraft: false, checks: 'fail', reviewDecision: 'review_required', requestedReviewers: ['tom-ek', 'platform'],
    }])
  })
})
