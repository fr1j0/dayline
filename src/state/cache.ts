import { invoke } from '@tauri-apps/api/core'
import { load } from '@tauri-apps/plugin-store'
import { GithubError, RateLimitError, TokenScopeError } from '../data/graphql'
import type { ProjectMeta, ReviewItem, WorkItem } from '../domain/types'

const CACHE_FILE = 'cache.json'
const SNAPSHOT_KEY = 'snapshot'
const ERROR_KEY = 'refreshError'
/** The whole board has its own file: it is large and changes seldom, while the other is written at every sync. */
const BOARD_FILE = 'board.json'
const BOARD_KEY = 'board'

/** The raw fetch result. Boards are rebuilt from it, so settings changes need no fetch. */
export interface Snapshot {
  viewer: string; items: WorkItem[]; reviews: ReviewItem[]; projects: ProjectMeta[]; fetchedAt: string
  /** The GitHub profile name; absent in caches written before it was fetched. */
  viewerName?: string | null
  /** How far back closed work was fetched (YYYY-MM-DD); absent in caches written before it was kept. */
  since?: string
  /**
   * Every item of my projects, for the expanded board without Mine; fetched only while a view asks for it, after my
   * work, and kept apart from it (KeptBoard). Nothing that counts my work reads it.
   */
  board?: WorkItem[] | null
  /** When `board` was fetched: it lands after my work, under the same fetchedAt. */
  boardAt?: string
}

/** The last good whole board, for the next launch: when it was fetched (ms), what for, and the projects only it brought. */
export interface KeptBoard { viewer: string; items: WorkItem[]; projects: ProjectMeta[]; at: number; key: string }

/** The last failed refresh, kept with the cache for the next launch. Never holds the token. */
interface StoredError {
  message: string; missing: string[] | null; status: number | null
  /** Rate-limited until then (ISO); absent in caches written before it was kept. */
  resetAt?: string | null
}

const openCache = (file = CACHE_FILE) => load(file, { defaults: {}, autoSave: false })
type Cache = Awaited<ReturnType<typeof openCache>>

function toError(e: StoredError | null | undefined): Error | null {
  if (!e) return null
  if (e.missing) return new TokenScopeError(e.missing)
  if (e.resetAt) return new RateLimitError(e.resetAt)
  return e.status !== null && e.status !== undefined ? new GithubError(e.message, e.status) : new Error(e.message)
}
const toStored = (e: Error): StoredError => ({
  message: e.message, missing: e instanceof TokenScopeError ? e.missing : null,
  status: e instanceof GithubError ? e.status : null, resetAt: e instanceof RateLimitError ? e.resetAt : null,
})

/** The kept whole board; null when there is none, it cannot be read, or it is another account's. */
async function readBoard(viewer: string): Promise<KeptBoard | null> {
  try {
    const kept = await (await openCache(BOARD_FILE)).get<KeptBoard>(BOARD_KEY)
    return kept?.viewer === viewer && Array.isArray(kept.items) && Array.isArray(kept.projects) ? kept : null
  } catch {
    return null
  }
}

/** What the last session left: its last good fetch, the whole board, and the error of a failed fetch since. */
export async function readCache(): Promise<{ snapshot: Snapshot | null; board: KeptBoard | null; error: Error | null }> {
  const cache = await openCache()
  const snapshot = (await cache.get<Snapshot>(SNAPSHOT_KEY)) ?? null
  return { snapshot, board: snapshot && await readBoard(snapshot.viewer), error: toError(await cache.get<StoredError | null>(ERROR_KEY)) }
}

async function clearCachedData(cache: Cache): Promise<void> {
  await cache.delete(SNAPSHOT_KEY)
  await cache.delete(ERROR_KEY)
  await cache.delete(BOARD_KEY)
}

/**
 * Writes the cache while `live` says the session that asked still runs. A write still under way when the user signs out
 * is undone and the undone cache saved, so nothing of the signed-out account is persisted, even when the write throws.
 * Then the write's own error is the one passed on: an undo that fails as well is logged.
 */
async function writeCache(live: () => boolean, write: (cache: Cache) => Promise<void>, file = CACHE_FILE): Promise<void> {
  if (!live()) return
  const cache = await openCache(file)
  if (!live()) return
  const undo = async () => {
    await clearCachedData(cache)
    await cache.save()
  }
  try {
    await write(cache)
  } catch (e) {
    if (!live()) await undo().catch(() => console.warn('Could not clear the cache after a sign-out'))
    throw e
  }
  if (!live()) await undo()
  else await cache.save()
}

/** Keeps a good fetch, without the whole board, and forgets the error before it. */
export const cacheSnapshot = (live: () => boolean, snapshot: Snapshot) => writeCache(live, async (cache) => {
  await cache.set(SNAPSHOT_KEY, { ...snapshot, board: null })
  await cache.set(ERROR_KEY, null)
})
/** Keeps a good whole board. */
export const cacheBoard = (live: () => boolean, board: KeptBoard) => writeCache(live, (cache) => cache.set(BOARD_KEY, board), BOARD_FILE)
/** Keeps a failed refresh's error beside the last good fetch. */
export const cacheError = (live: () => boolean, error: Error) => writeCache(live, (cache) => cache.set(ERROR_KEY, toStored(error)))

/** Removes the token and the cached data that belongs to it. */
export async function clearSignedInData(): Promise<void> {
  await invoke('token_delete')
  for (const file of [BOARD_FILE, CACHE_FILE]) {
    const cache = await openCache(file)
    await clearCachedData(cache)
    await cache.save()
  }
}
