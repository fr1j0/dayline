import { GithubError, RateLimitError, TokenScopeError } from '../data/graphql'
import { rateLimitText } from '../rules/time'
import type { Board } from '../domain/types'

export type ReadyNotice =
  | { kind: 'offline'; since: string }
  | { kind: 'scope'; missing: string[] }
  | { kind: 'auth' }
  /** GitHub's rate limit is spent; nothing is fetched before `until` (ISO). */
  | { kind: 'rate_limited'; until: string }
  /** My work is fresh, but the whole board (Mine off, expanded) could not be fetched. */
  | { kind: 'board_failed' }

export type ViewState =
  | { kind: 'signed_out' }
  | { kind: 'loading' }
  | { kind: 'ready'; board: Board; notice: ReadyNotice | null }
  /** `retryAt`: rate-limited, so a retry waits until then (ISO). */
  | { kind: 'error'; message: string; canRetry: boolean; retryAt?: string }

const isAuthError = (e: Error) => e instanceof GithubError && e.status === 401

export function deriveViewState(args: {
  hasToken: boolean
  cache: { board: Board; fetchedAt: string } | null
  lastError: Error | null
  loading: boolean
}): ViewState {
  const { hasToken, cache, lastError, loading } = args
  if (!hasToken) return { kind: 'signed_out' }
  if (cache) {
    let notice: ReadyNotice | null = null
    if (lastError instanceof TokenScopeError) notice = { kind: 'scope', missing: lastError.missing }
    else if (lastError instanceof RateLimitError) notice = { kind: 'rate_limited', until: lastError.resetAt }
    else if (lastError && isAuthError(lastError)) notice = { kind: 'auth' }
    else if (lastError) notice = { kind: 'offline', since: cache.fetchedAt }
    return { kind: 'ready', board: cache.board, notice }
  }
  // A retry shows feedback instead of the previous error.
  if (loading) return { kind: 'loading' }
  if (lastError instanceof TokenScopeError) {
    return { kind: 'error', message: "Your token can't read projects. Add the read:project scope.", canRetry: false }
  }
  if (lastError && isAuthError(lastError)) {
    return { kind: 'error', message: 'GitHub refused the token. Sign in again.', canRetry: false }
  }
  if (lastError instanceof RateLimitError) {
    return { kind: 'error', message: rateLimitText(lastError.resetAt), canRetry: true, retryAt: lastError.resetAt }
  }
  if (lastError) return { kind: 'error', message: lastError.message, canRetry: true }
  // Token, no cache, no error: the first fetch is about to start.
  return { kind: 'loading' }
}
