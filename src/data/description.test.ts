import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDescriptions, fetchDescription } from './description'

const answer = (bodyText: string | null) => vi.fn(() => Promise.resolve(new Response(
  JSON.stringify({ data: { node: bodyText === null ? null : { bodyText } } }), { status: 200 },
)))

describe('fetchDescription', () => {
  beforeEach(() => clearDescriptions())

  it('asks for one node\'s plain-text body with the token, and trims it', async () => {
    const fetchImpl = answer('  Fix the focus ring.\n')
    expect(await fetchDescription('tok', 'I_1', fetchImpl)).toBe('Fix the focus ring.')
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect((init.headers as Record<string, string>).Authorization).toBe('bearer tok')
    const body = JSON.parse(String(init.body))
    expect(body.variables).toEqual({ id: 'I_1' })
    expect(body.query).toMatch(/bodyText/)
  })

  it('asks once a card for the session, an empty description included, and again after sign-out', async () => {
    const fetchImpl = answer('')
    expect(await fetchDescription('tok', 'I_2', fetchImpl)).toBe('')
    expect(await fetchDescription('tok', 'I_2', fetchImpl)).toBe('')
    expect(fetchImpl).toHaveBeenCalledOnce()
    clearDescriptions()
    await fetchDescription('tok', 'I_2', fetchImpl)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('forgets a description that lands after the sign-out it was asked before', async () => {
    let land = () => {}
    const slow = vi.fn(() => new Promise<Response>((r) => { land = () => r(new Response(JSON.stringify({ data: { node: { bodyText: 'old' } } }))) }))
    const before = fetchDescription('tok', 'I_4', slow)
    clearDescriptions()
    land()
    await before
    expect(await fetchDescription('tok2', 'I_4', answer('new'))).toBe('new')
  })

  it('reads a missing node as no description', async () => {
    expect(await fetchDescription('tok', 'I_3', answer(null))).toBe('')
  })
})
