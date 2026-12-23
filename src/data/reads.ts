/** What a read asks GitHub for. `team`: a repository's pull requests with their reviews. */
export type ReadKind = 'merged' | 'reviews' | 'open' | 'waiting' | 'issues' | 'teams' | 'team'
/** How far a read of several searches is. `part`: answers over what is known to be asked, 0 to 1. `waiting`: what has not all come yet. `found`: results so far. */
export interface ReadProgress { part: number; waiting: ReadKind[]; found: number }
/** One answer of a search: how many it found, and whether another page is asked for. */
export type Landed = (found: number, more: boolean) => void

/** Follows a read of `searches`. A further page is one more to wait for, known with the answer before it, so `part` never falls. */
export function tracker(searches: ReadKind[], tell?: (p: ReadProgress) => void): (kind: ReadKind) => Landed {
  const waiting = [...searches]
  let [asked, answered, found] = [searches.length, 0, 0]
  return (kind) => (n, more) => {
    answered += 1
    found += n
    if (more) asked += 1
    else waiting.splice(waiting.indexOf(kind), 1)
    tell?.({ part: answered / asked, waiting: [...waiting], found })
  }
}
