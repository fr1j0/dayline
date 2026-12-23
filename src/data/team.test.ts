import { describe, expect, it, vi } from 'vitest'
import type { ReadProgress } from './reads'
import { fetchTeam } from './team'

// Invented people and repository.
const NOW = new Date('2026-12-16T03:00:00Z')
const who = (login: string, __typename = 'User') => ({ __typename, login, avatarUrl: `https://avatars.githubusercontent.com/${login}` })
const person = (login: string) => ({ login, avatarUrl: `https://avatars.githubusercontent.com/${login}` })
const at = (d: number) => `2026-12-${String(d).padStart(2, '0')}T03:00:00Z`
const review = (login: string, state = 'APPROVED', type = 'User') => ({ author: who(login, type), state, submittedAt: at(10) })
const pr = (number: number, over: object = {}) => ({
  __typename: 'PullRequest', number, title: `Change ${number}`, url: `https://github.com/acme/app/pull/${number}`, mergedAt: at(11), author: who('ana'),
  reviews: { nodes: [] }, comments: { nodes: [] }, ...over,
})
const page = (nodes: object[], issueCount = nodes.length) => ({ search: { issueCount, pageInfo: { hasNextPage: false, endCursor: null }, nodes } })

/** Answers the search for open ones with `open`, the first of the others with `recent`. */
function github(recent: object[], open: object[] = [], count?: number) {
  const asked: string[] = []
  let given = false
  const impl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const { variables } = JSON.parse(String(init?.body)) as { variables: { q: string } }
    asked.push(variables.q)
    const isOpen = variables.q.includes('is:open')
    const nodes = isOpen ? open : given ? [] : recent
    if (!isOpen) given = true
    return new Response(JSON.stringify({ data: page(nodes, isOpen ? open.length : count ?? nodes.length) }), { status: 200 })
  })
  return { asked, read: () => fetchTeam('tok', 'acme/app', NOW, impl as unknown as typeof fetch) }
}

describe('fetchTeam', () => {
  it('reads the last four weeks of one repository, a search for each half week, and all that is open', async () => {
    const { asked, read } = github([])
    const team = await read()
    expect(asked).toHaveLength(9)
    expect(asked.every((q) => q.startsWith('repo:acme/app is:pr '))).toBe(true)
    expect(asked.filter((q) => q.includes('is:open'))).toHaveLength(1)
    expect(team).toMatchObject({ repo: 'acme/app', since: '2026-11-18T03:00:00.000Z', fetchedAt: NOW.toISOString(), truncated: false })
    // Next to one another, from the first moment to after the last.
    const ranges = asked.filter((q) => q.includes('updated:')).map((q) => /updated:(\S+)/.exec(q)![1])
    expect(ranges.slice(0, 2)).toEqual(['2026-11-18T03:00:00Z..2026-11-21T14:59:59Z', '2026-11-21T15:00:00Z..2026-11-25T02:59:59Z'])
    expect(ranges).toHaveLength(8)
    ranges.slice(1).forEach((r, i) => expect(Date.parse(r.replace('>=', '').split('..')[0])).toBe(Date.parse(ranges[i].split('..')[1]) + 1000))
    expect(ranges[7]).toBe('>=2026-12-12T15:00:00Z')
  })

  it('keeps the reviews people gave, and leaves out bots, reviews not sent and deleted accounts', async () => {
    const reviews = { nodes: [review('ben'), review('ci', 'APPROVED', 'Bot'), review('ci[bot]'), { ...review('cleo', 'PENDING'), submittedAt: null }, { ...review('x'), author: null }, review('dev', 'DISMISSED')] }
    const [one] = (await github([pr(1, { reviews })]).read()).pulls
    expect(one).toEqual({
      url: 'https://github.com/acme/app/pull/1', number: 1, title: 'Change 1', author: person('ana'), mergedAt: at(11), discussed: true, mergedBy: 'other', lines: 0,
      reviews: [{ by: person('ben'), at: at(10), state: 'approved' }, { by: person('dev'), at: at(10), state: 'dismissed' }],
    })
  })

  it('leaves out pull requests by bots', async () => {
    expect((await github([pr(1, { author: who('updates', 'Bot') }), pr(2, { author: null })]).read()).pulls).toEqual([])
  })

  it('knows one a teammate only commented on from one only its author or a bot did', async () => {
    const said = (login: string, type?: string) => ({ comments: { nodes: [{ author: who(login, type) }] } })
    const { pulls } = await github([pr(1, said('ben')), pr(2, said('ana')), pr(3, said('ci', 'Bot'))]).read()
    expect(pulls.map((x) => x.discussed)).toEqual([true, false, false])
  })

  it('reads who an open one asks by name, since they were last asked, and leaves teams out', async () => {
    const ask = (login: string, day: number) => ({ createdAt: at(day), requestedReviewer: who(login) })
    const [one] = (await github([], [pr(4, {
      mergedAt: null, createdAt: at(1), isDraft: false, reviewDecision: 'REVIEW_REQUIRED', commits: { nodes: [{ commit: { committedDate: at(9) } }] },
      reviewRequests: { nodes: [{ requestedReviewer: who('ben') }, { requestedReviewer: { __typename: 'Team' } }, { requestedReviewer: who('cleo') }, { requestedReviewer: null }] },
      timelineItems: { nodes: [ask('ben', 2), ask('ben', 8), { createdAt: at(3), requestedReviewer: { __typename: 'Team' } }] },
    })]).read()).open
    expect(one).toMatchObject({ isDraft: false, approved: false, pushedAt: at(9), asked: [{ who: person('ben'), at: at(8) }, { who: person('cleo'), at: at(1) }] })
  })

  it('knows a draft and one that is approved', async () => {
    const { open } = await github([], [pr(1, { isDraft: true }), pr(2, { reviewDecision: 'APPROVED' })]).read()
    expect(open.map((x) => [x.isDraft, x.approved])).toEqual([[true, false], [false, true]])
  })

  it('says when GitHub found more than it gave', async () => {
    expect((await github([pr(1)], [], 1400).read()).truncated).toBe(true)
  })

  it('keeps when each person did something: opened, committed, reviewed and commented, bots left out', async () => {
    const commit = (login: string | null, day: number, type?: string) => ({ commit: { authoredDate: at(day), committedDate: at(28), author: { user: login && who(login, type) } } })
    const { activity } = await github([pr(1, {
      createdAt: at(1), commits: { nodes: [commit('ana', 2), commit('ana', 2), commit(null, 3), commit('ci', 3, 'Bot')] },
      reviews: { nodes: [review('ben')] }, comments: { nodes: [{ author: who('ben'), createdAt: at(12) }] },
    })]).read()
    expect(activity).toEqual([{ who: person('ana'), at: [at(1), at(2)] }, { who: person('ben'), at: [at(10), at(12)] }])
  })

  it('knows who merged one, the author, a bot or someone else, and how big it is', async () => {
    const { pulls } = await github([
      pr(1, { mergedBy: who('ana'), additions: 30, deletions: 12 }), pr(2, { mergedBy: who('ci', 'Bot') }), pr(3, { mergedBy: who('ben') }), pr(4, { mergedBy: null }),
    ]).read()
    expect(pulls.map((x) => x.mergedBy)).toEqual(['author', 'bot', 'other', 'other'])
    expect(pulls[0].lines).toBe(42)
  })

  it('tells how far it is with every answer, and how many pull requests came so far, the open ones apart', async () => {
    const said: ReadProgress[] = []
    const impl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { variables: { q, cursor } } = JSON.parse(String(init?.body)) as { variables: { q: string; cursor: string | null } }
      const further = q.includes('updated:>=') && cursor === null
      return new Response(JSON.stringify({ data: { search: { issueCount: 2, pageInfo: { hasNextPage: further, endCursor: further ? 'next' : null }, nodes: [pr(1)] } } }), { status: 200 })
    })
    await fetchTeam('tok', 'acme/app', NOW, impl as unknown as typeof fetch, (p) => said.push(p))
    expect(said).toHaveLength(10)
    expect(said.map((p) => p.part)).toEqual([...said.map((p) => p.part)].sort((a, b) => a - b))
    expect(said[said.length - 1]).toEqual({ part: 1, waiting: [], found: 9 })
  })
})
