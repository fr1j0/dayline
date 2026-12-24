import type { MetricsHistory } from '../domain/types'

/** What a read asks GitHub for. */
export type ReadKind = 'merged' | 'reviews' | 'open' | 'waiting' | 'issues' | 'teams'
/** How far a read of several searches is. `part`: answers over what is known to be asked, 0 to 1. `waiting`: what has not all come yet. */
export interface ReadProgress { part: number; waiting: ReadKind[] }
/**
 * A part of the history that is read in full, before the rest is: what you finished, the reviews asked of you, or your
 * open pull requests. Each is whole by itself, so a page can show it beside older ones.
 */
export interface HistoryPart {
  lists: Partial<Pick<MetricsHistory, 'merged' | 'closedIssues' | 'requests' | 'openPulls'>>
  truncated: Partial<MetricsHistory['truncated']>
}
/** The parts, by what each waits for. */
export const PARTS = { finished: ['merged', 'issues'], reviews: ['reviews', 'waiting', 'teams'], open: ['open'] } satisfies Record<string, ReadKind[]>
export type PartName = keyof typeof PARTS
/** One answer of a search, and whether another page is asked for. */
export type Landed = (more: boolean) => void

/** Follows a read of `searches`. A further page is one more to wait for, known with the answer before it, so `part` never falls. */
export function tracker(searches: ReadKind[], tell?: (p: ReadProgress) => void): (kind: ReadKind) => Landed {
  const waiting = [...searches]
  let [asked, answered] = [searches.length, 0]
  return (kind) => (more) => {
    answered += 1
    if (more) asked += 1
    else waiting.splice(waiting.indexOf(kind), 1)
    tell?.({ part: answered / asked, waiting: [...waiting] })
  }
}
