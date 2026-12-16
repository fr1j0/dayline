import { TokenScopeError } from '../data/graphql'
import type { Board } from '../domain/types'

export type ViewState =
  | { kind: 'signed_out' }
  | { kind: 'loading' }
  | { kind: 'ready'; board: Board; offlineSince: string | null }
  | { kind: 'error'; message: string; canRetry: boolean }

export function deriveViewState(args: {
  hasToken: boolean
  cache: { board: Board; fetchedAt: string } | null
  lastError: Error | null
  loading: boolean
}): ViewState {
  const { hasToken, cache, lastError } = args
  if (!hasToken) return { kind: 'signed_out' }
  if (cache) return { kind: 'ready', board: cache.board, offlineSince: lastError ? cache.fetchedAt : null }
  if (lastError instanceof TokenScopeError) {
    return { kind: 'error', message: "Your token can't read projects. Add the read:project scope.", canRetry: false }
  }
  if (lastError) return { kind: 'error', message: lastError.message, canRetry: true }
  // Token, no cache, no error: the first fetch is running or about to.
  return { kind: 'loading' }
}
