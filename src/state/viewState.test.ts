import { describe, it, expect } from 'vitest'
import { deriveViewState } from './viewState'
import { GithubError, RateLimitError, TokenScopeError } from '../data/graphql'
import type { Board } from '../domain/types'

const board = { mode: { kind: 'week', weekdays: [], todayIndex: 0, doneSince: '2026-12-09' }, cells: {}, needsYou: 0, generatedAt: 'x' } as unknown as Board
const cache = { board, fetchedAt: '2026-12-16T09:00:00Z' }

describe('deriveViewState', () => {
  it('is signed_out without a token', () => {
    expect(deriveViewState({ hasToken: false, cache: null, lastError: null, loading: false })).toEqual({ kind: 'signed_out' })
  })
  it('is loading with a token, no cache and a fetch in flight', () => {
    expect(deriveViewState({ hasToken: true, cache: null, lastError: null, loading: true })).toEqual({ kind: 'loading' })
  })
  it('is a retryable error with no cache and an error', () => {
    expect(deriveViewState({ hasToken: true, cache: null, lastError: new GithubError('boom', 500), loading: false }))
      .toEqual({ kind: 'error', message: 'boom', canRetry: true })
  })
  it('is ready and offline since the cache time when a cache and an error exist', () => {
    expect(deriveViewState({ hasToken: true, cache, lastError: new Error('net'), loading: false }))
      .toEqual({ kind: 'ready', board, notice: { kind: 'offline', since: cache.fetchedAt } })
  })
  it('shows the rate limit notice, with when it retries, for a rate limit with a cache', () => {
    expect(deriveViewState({ hasToken: true, cache, lastError: new RateLimitError('2026-12-16T07:05:00Z'), loading: false }))
      .toEqual({ kind: 'ready', board, notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } })
  })
  it('says when it retries for a rate limit with no cache', () => {
    expect(deriveViewState({ hasToken: true, cache: null, lastError: new RateLimitError('2026-12-16T07:05:00Z'), loading: false }))
      .toEqual({ kind: 'error', message: 'GitHub rate limit reached. Retrying at 14:05.', canRetry: true, retryAt: '2026-12-16T07:05:00Z' })
  })
  it('shows the scope notice, not offline, for a scope error with a cache', () => {
    expect(deriveViewState({ hasToken: true, cache, lastError: new TokenScopeError(['read:project']), loading: false }))
      .toEqual({ kind: 'ready', board, notice: { kind: 'scope', missing: ['read:project'] } })
  })
  it('shows the auth notice for a 401 with a cache', () => {
    expect(deriveViewState({ hasToken: true, cache, lastError: new GithubError('Bad credentials', 401), loading: false }))
      .toEqual({ kind: 'ready', board, notice: { kind: 'auth' } })
  })
  it('is an error that cannot retry for a 401 with no cache', () => {
    expect(deriveViewState({ hasToken: true, cache: null, lastError: new GithubError('Bad credentials', 401), loading: false }))
      .toEqual({ kind: 'error', message: 'GitHub refused the token. Sign in again.', canRetry: false })
  })
  it('is loading, not the old error, while a retry runs', () => {
    expect(deriveViewState({ hasToken: true, cache: null, lastError: new Error('net'), loading: true })).toEqual({ kind: 'loading' })
  })
  it('is ready online with a cache and no error', () => {
    expect(deriveViewState({ hasToken: true, cache, lastError: null, loading: false }))
      .toEqual({ kind: 'ready', board, notice: null })
  })
  it('explains a missing scope without retry', () => {
    expect(deriveViewState({ hasToken: true, cache: null, lastError: new TokenScopeError(['read:project']), loading: false }))
      .toEqual({ kind: 'error', message: "Your token can't read projects. Add the read:project scope.", canRetry: false })
  })
})
