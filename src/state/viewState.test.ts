import { describe, it, expect } from 'vitest'
import { deriveViewState } from './viewState'
import { GithubError, TokenScopeError } from '../data/graphql'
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
      .toEqual({ kind: 'ready', board, offlineSince: cache.fetchedAt })
  })
  it('is ready online with a cache and no error', () => {
    expect(deriveViewState({ hasToken: true, cache, lastError: null, loading: false }))
      .toEqual({ kind: 'ready', board, offlineSince: null })
  })
  it('explains a missing scope without retry', () => {
    expect(deriveViewState({ hasToken: true, cache: null, lastError: new TokenScopeError(['read:project']), loading: false }))
      .toEqual({ kind: 'error', message: "Your token can't read projects. Add the read:project scope.", canRetry: false })
  })
})
