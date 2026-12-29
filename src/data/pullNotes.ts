import type { ChecksState } from '../domain/types'
import { gql } from './graphql'
import { pullNotesQuery } from './queries'

interface Nodes<T> { nodes: (T | null)[] }
/** A check run, or an older commit status, which says the same under other names. */
interface RawContext { name?: string; conclusion?: string | null; context?: string; state?: string; isRequired: boolean }
type RawContexts = Nodes<RawContext> & { pageInfo: { hasNextPage: boolean } }
/** What GitHub says of an open pull request beyond its state: its review threads, and its checks when some fail. */
export interface PullNotes {
  reviewThreads?: Nodes<{ isResolved: boolean }>
  commits?: Nodes<{ commit: { statusCheckRollup: { contexts: RawContexts } | null } }>
}

const FAILED = ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE']
const RUNNING = ['PENDING', 'EXPECTED']

/**
 * How a pull request's checks stand for merging it. GitHub's own answer is "failing" as soon as one fails, optional ones
 * too; here only a required one does. Where nothing is required, or GitHub did not say, any failure counts.
 */
export function settled(checks: ChecksState, contexts: RawContexts | undefined): { checks: ChecksState; blocking: string[]; optional: string[] } {
  const list = (contexts?.nodes ?? []).filter((c) => c !== null)
  const result = (c: RawContext) => c.conclusion ?? c.state ?? ''
  const names = (of: RawContext[]) => [...new Set(of.map((c) => c.name ?? c.context ?? '').filter(Boolean))]
  if (checks !== 'fail') return { checks, blocking: [], optional: [] }
  const failed = list.filter((c) => FAILED.includes(result(c)))
  const required = list.filter((c) => c.isRequired)
  if (required.length === 0) return { checks, blocking: names(failed), optional: [] }
  const blocking = names(failed.filter((c) => c.isRequired))
  const optional = names(failed.filter((c) => !c.isRequired))
  if (blocking.length > 0 || failed.length === 0 || contexts!.pageInfo.hasNextPage) return { checks, blocking, optional }
  return { checks: required.some((c) => !result(c) || RUNNING.includes(result(c))) ? 'pending' : 'pass', blocking, optional }
}

interface RawPull {
  id?: string; state: string; isDraft: boolean; notes?: PullNotes
  commits?: Nodes<{ commit: { statusCheckRollup: { state: string } | null } }>
}
interface RawNode extends Partial<RawPull> {
  closedByPullRequestsReferences?: Nodes<RawPull>
  subIssues?: Nodes<RawNode>
}

/** The pull requests of a read item: itself, the ones that close it, and its sub-issues'. */
function pullsOf(node: RawNode): RawPull[] {
  const own = node.isDraft === undefined ? [] : [node as RawPull]
  return [
    ...own, ...(node.closedByPullRequestsReferences?.nodes ?? []).filter((p) => p !== null),
    ...(node.subIssues?.nodes ?? []).flatMap((s) => (s ? pullsOf(s) : [])),
  ]
}

const BATCH = 20
const fails = (p: RawPull) => ['FAILURE', 'ERROR'].includes(p.commits?.nodes[0]?.commit.statusCheckRollup?.state ?? '')

/**
 * Adds to each open pull request among the read items what was raised on it (PullNotes), each asked about once. It is
 * extra: an answer that does not come leaves them as they were, so a failing check stays failing, and the sync goes on.
 */
export async function addPullNotes(token: string, items: readonly unknown[], limit: number, fetchImpl: typeof fetch): Promise<void> {
  const byId = new Map<string, RawPull[]>()
  for (const p of items.flatMap((n) => (n ? pullsOf(n as RawNode) : []))) {
    if (p.id && p.state === 'OPEN' && !p.isDraft) byId.set(p.id, [...(byId.get(p.id) ?? []), p])
  }
  const ids = [...byId.keys()]
  const batches = Array.from({ length: Math.ceil(ids.length / BATCH) }, (_, i) => ids.slice(i * BATCH, (i + 1) * BATCH))
  const worker = async () => {
    for (let batch = batches.shift(); batch; batch = batches.shift()) {
      const query = pullNotesQuery(batch.map((id) => fails(byId.get(id)![0])))
      const variables = Object.fromEntries(batch.map((id, i) => [`p${i}`, id]))
      const answer = await gql<Record<string, PullNotes | null>>(token, query, variables, fetchImpl).catch(() => null)
      batch.forEach((id, i) => {
        const notes = answer?.[`p${i}`]
        if (notes) for (const p of byId.get(id)!) p.notes = notes
      })
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, batches.length) }, worker))
}
