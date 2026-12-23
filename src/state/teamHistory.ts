import { invoke } from '@tauri-apps/api/core'
import { fetchTeam } from '../data/team'
import type { TeamHistory } from '../domain/types'
import { clearReadProgress, setReadProgress } from './readProgress'

/** How long a repository's reviews are served from memory: what waits now is part of them, so not for long. */
export const TEAM_CACHE_MS = 10 * 60_000

// Memory only, by repository; nothing here is written to disk.
const cache = new Map<string, { at: number; data: TeamHistory }>()
const inflight = new Map<string, Promise<TeamHistory>>()
let generation = 0

/** Sign-out: forget every repository, and drop the result of any read still on its way. */
export function clearTeamHistory(): void {
  generation += 1
  cache.clear()
  inflight.clear()
  clearReadProgress()
}

/** Who reviewed whose pull requests in a repository, for Flow's Team view. */
export function readTeam(repo: string): Promise<TeamHistory> {
  const hit = cache.get(repo)
  if (hit && Date.now() - hit.at < TEAM_CACHE_MS) return Promise.resolve(hit.data)
  const running = inflight.get(repo)
  if (running) return running
  const run = generation
  setReadProgress(repo, null)
  const p = (async () => {
    const token = await invoke<string | null>('token_get')
    if (!token) throw new Error('no token')
    const data = await fetchTeam(token, repo, new Date(), undefined, (p) => { if (run === generation) setReadProgress(repo, p) })
    if (run !== generation) throw new Error('signed out')
    cache.set(repo, { at: Date.now(), data })
    return data
  })()
  inflight.set(repo, p)
  const done = () => { if (inflight.get(repo) === p) inflight.delete(repo) }
  p.then(done, done)
  return p
}
