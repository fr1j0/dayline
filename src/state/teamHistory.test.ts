import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const invokeMock = vi.fn()
const fetchTeamMock = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
vi.mock('../data/team', () => ({ fetchTeam: (...a: unknown[]) => fetchTeamMock(...a) }))

import { useReadProgress } from './readProgress'
import { clearTeamHistory, readTeam, TEAM_CACHE_MS } from './teamHistory'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 16, 10))
  invokeMock.mockReset().mockResolvedValue('tok')
  fetchTeamMock.mockReset().mockImplementation(async (_t: string, repo: string) => ({ repo }))
  clearTeamHistory()
})
afterEach(() => { vi.useRealTimers() })

describe('readTeam', () => {
  it('reads each repository once, and serves it from memory for ten minutes', async () => {
    expect(TEAM_CACHE_MS).toBe(10 * 60_000)
    expect(await readTeam('acme/app')).toEqual({ repo: 'acme/app' })
    expect(await readTeam('acme/api')).toEqual({ repo: 'acme/api' })
    vi.advanceTimersByTime(TEAM_CACHE_MS - 1)
    await readTeam('acme/app')
    expect(fetchTeamMock).toHaveBeenCalledTimes(2)
    expect(fetchTeamMock).toHaveBeenCalledWith('tok', 'acme/app', expect.any(Date), undefined, expect.any(Function))
    vi.advanceTimersByTime(1)
    await readTeam('acme/app')
    expect(fetchTeamMock).toHaveBeenCalledTimes(3)
  })

  it('asks once for two that want it at the same time', async () => {
    await Promise.all([readTeam('acme/app'), readTeam('acme/app')])
    expect(fetchTeamMock).toHaveBeenCalledTimes(1)
  })

  it('fails without a token, and reads again after a failure', async () => {
    invokeMock.mockResolvedValueOnce(null)
    await expect(readTeam('acme/app')).rejects.toThrow()
    expect(await readTeam('acme/app')).toEqual({ repo: 'acme/app' })
  })

  it('tells how far a read is, until sign-out', async () => {
    const half = { part: .5, waiting: [], found: 4 }
    const seen = () => renderHook(() => useReadProgress('acme/app')).result.current
    fetchTeamMock.mockReturnValueOnce(new Promise(() => {}))
    void readTeam('acme/app')
    await vi.advanceTimersByTimeAsync(0)
    const tell = fetchTeamMock.mock.calls[0][4] as (p: object) => void
    tell(half)
    expect(seen()).toEqual(half)
    clearTeamHistory()
    expect(seen()).toBeNull()
    tell(half)
    expect(seen()).toBeNull()
  })

  it('forgets it all on sign-out, what is still on its way too', async () => {
    let land!: (v: unknown) => void
    fetchTeamMock.mockReturnValueOnce(new Promise((r) => { land = r }))
    const late = readTeam('acme/app')
    await vi.advanceTimersByTimeAsync(0)
    clearTeamHistory()
    land({ repo: 'old' })
    await expect(late).rejects.toThrow()
    expect(await readTeam('acme/app')).toEqual({ repo: 'acme/app' })
  })
})
