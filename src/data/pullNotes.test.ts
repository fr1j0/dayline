import { describe, expect, it, vi } from 'vitest'
import { addPullNotes, settled } from './pullNotes'

interface Context { name?: string; conclusion?: string | null; context?: string; state?: string; isRequired: boolean }
const run = (name: string, conclusion: string | null, isRequired: boolean): Context => ({ name, conclusion, isRequired })
const contexts = (nodes: Context[], hasNextPage = false) => ({ pageInfo: { hasNextPage }, nodes })

describe('settled', () => {
  it('is failing only for a check that blocks merging, and names it', () => {
    expect(settled('fail', contexts([run('unit', 'FAILURE', true), run('lint', 'FAILURE', false), run('build', 'SUCCESS', true)])))
      .toEqual({ checks: 'fail', blocking: ['unit'], optional: ['lint'] })
  })

  it('is passing when only optional checks fail, and running while a required one runs', () => {
    expect(settled('fail', contexts([run('lint', 'TIMED_OUT', false), run('build', 'SUCCESS', true)]))).toEqual({ checks: 'pass', blocking: [], optional: ['lint'] })
    expect(settled('fail', contexts([run('lint', 'FAILURE', false), run('build', null, true)]))).toMatchObject({ checks: 'pending', optional: ['lint'] })
    expect(settled('fail', contexts([{ context: 'ci/old', state: 'ERROR', isRequired: false }, { context: 'ci', state: 'PENDING', isRequired: true }])))
      .toMatchObject({ checks: 'pending', optional: ['ci/old'] })
  })

  it('keeps every failure where the repository requires no check, or when it cannot be sure', () => {
    expect(settled('fail', contexts([run('unit', 'FAILURE', false), run('build', 'SUCCESS', false)]))).toEqual({ checks: 'fail', blocking: ['unit'], optional: [] })
    expect(settled('fail', undefined)).toEqual({ checks: 'fail', blocking: [], optional: [] })
    expect(settled('fail', contexts([run('lint', 'FAILURE', false), run('build', 'SUCCESS', true)], true)).checks).toBe('fail')
    expect(settled('fail', contexts([run('build', 'SUCCESS', true)])).checks).toBe('fail')
  })

  it('is running when none of its checks has failed and some still run: they started again after GitHub said failing', () => {
    expect(settled('fail', contexts([run('unit', null, true), run('lint', 'SUCCESS', false)]))).toEqual({ checks: 'pending', blocking: [], optional: [] })
    expect(settled('fail', contexts([run('unit', null, false)])).checks).toBe('pending')
    expect(settled('fail', contexts([run('unit', null, true)], true)).checks).toBe('fail')
  })

  it('leaves other states as they are, and names a check once', () => {
    expect(settled('pending', undefined)).toEqual({ checks: 'pending', blocking: [], optional: [] })
    expect(settled('fail', contexts([run('lint', 'FAILURE', false), run('lint', 'FAILURE', false), run('build', 'SUCCESS', true)])).optional).toEqual(['lint'])
  })
})

describe('settled, when a check ran more than once on the same commit', () => {
  const at = (c: Context, startedAt: string | null, workflow = 'CI', event = 'pull_request') =>
    ({ ...c, startedAt, checkSuite: { workflowRun: { event, workflow: { name: workflow } } } })

  it('goes by its latest run: one cancelled for a newer one that passed does not fail, whichever comes first', () => {
    const runs = [
      at(run('status', 'FAILURE', true), '2026-12-30T12:03:16Z'), at(run('status', 'SUCCESS', true), '2026-12-30T12:13:36Z'),
      at(run('unit', 'CANCELLED', false), '2026-12-30T12:02:55Z'), at(run('unit', 'SKIPPED', false), '2026-12-30T12:03:28Z'),
      at(run('walls', 'FAILURE', false), '2026-12-30T12:14:26Z'),
    ]
    const now = { checks: 'pass', blocking: [], optional: ['walls'] }
    expect(settled('fail', contexts(runs))).toEqual(now)
    expect(settled('fail', contexts([...runs].reverse()))).toEqual(now)
    expect(settled('fail', contexts(runs.slice(0, 4)))).toEqual({ checks: 'pass', blocking: [], optional: [] })
  })

  it('takes one that has not started yet as the latest, and still fails when the latest failed', () => {
    const passed = at(run('status', 'SUCCESS', true), '2026-12-30T12:00:00Z'), failed = at(run('status', 'FAILURE', true), '2026-12-30T12:05:00Z')
    expect(settled('fail', contexts([failed, passed]))).toMatchObject({ checks: 'fail', blocking: ['status'] })
    expect(settled('fail', contexts([at(run('status', null, true), null), failed]))).toMatchObject({ checks: 'pending', blocking: [] })
  })

  it('keeps apart checks of one name from different workflows or events', () => {
    const early = '2026-12-30T12:00:00Z', late = '2026-12-30T12:05:00Z'
    expect(settled('fail', contexts([at(run('build', 'FAILURE', true), early, 'App'), at(run('build', 'SUCCESS', true), late, 'Docs')])).blocking).toEqual(['build'])
    expect(settled('fail', contexts([at(run('build', 'FAILURE', true), early, 'App', 'push'), at(run('build', 'SUCCESS', true), late, 'App')])).blocking).toEqual(['build'])
  })

  it('does the same where the repository requires no check', () => {
    expect(settled('fail', contexts([at(run('unit', 'CANCELLED', false), '2026-12-30T12:00:00Z'), at(run('unit', 'SUCCESS', false), '2026-12-30T12:05:00Z')])))
      .toEqual({ checks: 'pass', blocking: [], optional: [] })
  })
})

describe('addPullNotes', () => {
  const pull = (id: string, over: object = {}) => ({
    __typename: 'PullRequest', id, state: 'OPEN', isDraft: false, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] }, ...over,
  })
  const failing = { commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }
  const serve = (answer: (vars: Record<string, string>, query: string) => object) => vi.fn(async (_: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(init.body as string)
    return new Response(JSON.stringify({ data: answer(variables, query) }))
  })
  const notes = { reviewThreads: { nodes: [{ isResolved: false }, { isResolved: true }] } }

  it('asks once about each open pull request, wherever it is, and its checks only when some fail', async () => {
    const nodes = [
      pull('P1', failing), pull('P2', { state: 'MERGED' }), pull('P3', { isDraft: true }),
      { __typename: 'Issue', id: 'I1', closedByPullRequestsReferences: { nodes: [pull('P1', failing), pull('P4')] },
        subIssues: { nodes: [{ id: 'I2', closedByPullRequestsReferences: { nodes: [pull('P5')] } }] } },
    ]
    const f = serve((vars) => Object.fromEntries(Object.entries(vars).map(([k, id]) => [k, { id, ...notes }])))
    await addPullNotes('tok', nodes, 2, f as unknown as typeof fetch)
    expect(f).toHaveBeenCalledTimes(1)
    const { query, variables } = JSON.parse(f.mock.calls[0][1].body as string)
    expect(Object.values(variables)).toEqual(['P1', 'P4', 'P5'])
    expect(query.match(/isRequired\(pullRequestId: \$p0\)/g)).toHaveLength(2)
    expect(query).not.toContain('isRequired(pullRequestId: $p1)')
    // What tells a check's latest run from the ones before it.
    for (const field of ['startedAt', 'createdAt', 'workflowRun { event workflow { name } }']) expect(query).toContain(field)
    expect(nodes[0]).toMatchObject({ notes })
    expect((nodes[3] as { closedByPullRequestsReferences: { nodes: object[] } }).closedByPullRequestsReferences.nodes[0]).toMatchObject({ notes })
  })

  it('never stops a sync: without an answer, the pull requests stay as they were', async () => {
    const node = pull('P1', failing)
    await addPullNotes('tok', [node], 2, (async () => new Response('', { status: 403 })) as unknown as typeof fetch)
    expect(node).not.toHaveProperty('notes')
  })

  it('asks nothing when no pull request is open', async () => {
    const f = serve(() => ({}))
    await addPullNotes('tok', [pull('P2', { state: 'CLOSED' })], 2, f as unknown as typeof fetch)
    expect(f).not.toHaveBeenCalled()
  })
})
