import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Person, TeamHistory, TeamOpenPull, TeamPull } from '../domain/types'
import { TeamFlow } from './TeamFlow'

// Invented people. Wednesday 16 December 2026, 10:00 in Bangkok.
const NOW = new Date('2026-12-16T10:00:00+07:00')
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()
const p = (login: string): Person => ({ login, avatarUrl: `https://avatars.githubusercontent.com/${login}` })
let n = 0
const pull = (author: string, by: string[]): TeamPull => {
  n += 1
  return { url: `https://github.com/acme/app/pull/${n}`, number: n, title: `Change ${n}`, author: p(author), mergedAt: ago(24), reviews: by.map((b) => ({ by: p(b), at: ago(30), state: 'approved' })), discussed: by.length > 0 }
}
const open = (author: string, over: Partial<TeamOpenPull> = {}): TeamOpenPull => ({ ...pull(author, []), mergedAt: null, isDraft: false, approved: false, pushedAt: ago(40), asked: [], ...over })
/** Ten days of work from one hour to another. */
const days = (login: string, from: number, to: number) => ({
  who: p(login), at: Array.from({ length: 10 }, (_, d) => Array.from({ length: to - from }, (_, h) => new Date(2026, 11, 15 - d, from + h).toISOString())).flat(),
})
const TEAM: TeamHistory = {
  repo: 'acme/app', since: ago(28 * 24), fetchedAt: '2026-12-16T09:42:00+07:00', truncated: false,
  activity: [days('jo-park', 9, 18), days('ana', 15, 24), days('ben', 20, 29)],
  pulls: [pull('ana', ['jo-park']), pull('jo-park', ['ana']), pull('jo-park', ['ana']), pull('ben', ['ana']), pull('ben', [])],
  open: [open('jo-park', { asked: [{ who: p('ana'), at: ago(20) }] }), open('ana', { asked: [{ who: p('jo-park'), at: ago(3) }] }), open('ben')],
}
const many = (count: number): TeamHistory => ({ ...TEAM, open: [], pulls: Array.from({ length: count }, (_, i) => pull('jo-park', [`mate-${i}`])) })
const show = async (over: Partial<Parameters<typeof TeamFlow>[0]> = {}, team: TeamHistory = TEAM) => {
  const props = { repo: 'acme/app', repos: ['acme/app', 'acme/api'], viewer: 'jo-park', now: NOW, fresh: 1 as unknown, pausedUntil: null, read: vi.fn(async () => team), onRepo: vi.fn(), onClose: vi.fn(), ...over }
  const r = render(<TeamFlow {...props} />)
  await act(async () => {})
  return { ...r, props, again: async (more: Partial<typeof props>) => { r.rerender(<TeamFlow {...props} {...more} />); await act(async () => {}) } }
}
const pairs = () => within(screen.getByRole('region', { name: 'Give and take' })).getAllByRole('listitem')

describe('TeamFlow', () => {
  it('sums up the reviews, what waits and how much was looked at together', async () => {
    await show()
    const cell = (name: string) => screen.getByRole('group', { name })
    expect(cell('Reviews')).toHaveTextContent('4between 3 people')
    expect(cell('Waiting now')).toHaveTextContent('31 for anyone, 2 for one person')
    expect(cell('With a teammate')).toHaveTextContent('4of 5 PRs merged')
  })

  it('says of each pair, in words, who reviewed how many of whose', async () => {
    await show()
    expect(pairs().map((li) => li.querySelector('.vh')!.textContent)).toEqual([
      'You reviewed 1 of ana’s, ana reviewed 2 of yours.', 'ana reviewed 1 of ben’s, ben reviewed 0 of ana’s.',
    ])
  })

  it('shows you once, whatever the number of teammates', async () => {
    await show({}, many(4))
    expect(within(screen.getByRole('region', { name: 'Give and take' })).getAllByText('You')).toHaveLength(1)
  })

  it('says beside a pair what waits between them, the long one marked', async () => {
    await show()
    const waits = [...pairs()[0].querySelectorAll('.gt-wait')]
    expect(waits.map((w) => w.textContent)).toEqual(['1 of yours, asked ana, 20h', '1 of ana’s, asked you, 3h'])
    expect(waits.map((w) => w.classList.contains('due'))).toEqual([true, false])
  })

  it('draws every bar on one scale', async () => {
    await show()
    expect([...pairs()[0].querySelectorAll<HTMLElement>('.gt-bar i')].map((b) => b.style.getPropertyValue('--of'))).toEqual(['0.5', '1'])
  })

  it('shows the five busiest teammates, and the others when asked', async () => {
    await show({}, many(8))
    expect(pairs()).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: '3 more' }))
    expect(pairs()).toHaveLength(8)
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(pairs()).toHaveLength(5)
  })

  it('says so when nobody reviewed anything', async () => {
    await show({}, { ...TEAM, pulls: [], open: [] })
    expect(screen.getByText('No reviews between people here in the last 4 weeks')).toBeInTheDocument()
  })

  it('offers your repositories while none is chosen, and reads nothing', async () => {
    const { props } = await show({ repo: null })
    expect(props.read).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'acme/api' }))
    expect(props.onRepo).toHaveBeenCalledWith('acme/api')
  })

  it('shows bones while it loads, and nothing of another repository', async () => {
    const { again } = await show()
    await again({ repo: 'acme/api', read: vi.fn(() => new Promise<TeamHistory>(() => {})) })
    expect(screen.getByRole('status', { name: 'Loading your team' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Give and take' })).toBeNull()
  })

  it('keeps what it shows while it is read again, and when that fails', async () => {
    const { again } = await show()
    await again({ fresh: 2, read: vi.fn(async () => { throw new Error('offline') }) })
    expect(pairs()).toHaveLength(2)
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your team's reviews")
  })

  it('offers to try again when it could not be read', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(TEAM)
    await show({ read })
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your team's reviews")
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await act(async () => {})
    expect(pairs()).toHaveLength(2)
  })

  it('waits while GitHub limits it, and reads once that ends', async () => {
    const { props, again } = await show({ pausedUntil: '2026-12-16T10:30:00+07:00' })
    expect(props.read).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('GitHub limits')
    await again({})
    await again({ pausedUntil: null })
    expect(props.read).toHaveBeenCalledTimes(1)
  })

  it('says where it comes from, what counts, and when it is not all', async () => {
    await show({}, { ...TEAM, truncated: true })
    const foot = document.querySelector('.mt-foot')!
    expect(foot).toHaveTextContent('From GitHub, fetched 09:42.')
    expect(foot).toHaveTextContent('Bots are not counted')
    expect(foot).toHaveTextContent('More than GitHub gives at once, so the oldest are missing.')
  })

  describe('When you overlap', () => {
    const panel = () => screen.getByRole('region', { name: 'When you overlap' })
    const people = () => within(panel()).getAllByRole('listitem')
    const aside = () => panel().querySelector('.mt-aside')

    it('says in words when each works, and what is shared with you', async () => {
      await show()
      expect(people().map((li) => li.querySelector('.vh')!.textContent)).toEqual([
        'You usually work 09 to 18.', 'ana usually works 15 to 24, 15 to 18 with you.', 'ben usually works 20 to 05, no shared hours with you.',
      ])
    })

    it('numbers every hour from the first start to the last end', async () => {
      await show({}, { ...TEAM, activity: TEAM.activity.slice(0, 2) })
      expect([...panel().querySelectorAll('.ov-hour')].map((h) => h.textContent)).toEqual(['09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24'])
    })

    it('lights the hours shared with whom you point at, and says them, until you leave', async () => {
      await show()
      expect(aside()).toHaveTextContent('usual hours, in your time')
      expect(panel().querySelector('.ov-band')).toBeNull()
      fireEvent.mouseEnter(people()[1])
      expect(aside()).toHaveTextContent('You and ana: 15 to 18')
      expect(panel().querySelectorAll('.ov-band')).toHaveLength(1)
      expect(people().map((li) => li.classList.contains('dim'))).toEqual([false, false, true])
      fireEvent.mouseLeave(people()[1])
      expect(aside()).toHaveTextContent('usual hours, in your time')
      expect(people().some((li) => li.classList.contains('dim'))).toBe(false)
    })

    it('says so of someone who shares none, and does the same for the keyboard', async () => {
      await show()
      fireEvent.focus(people()[2])
      expect(aside()).toHaveTextContent('You and ben: no shared hours')
      expect(panel().querySelector('.ov-band')).toBeNull()
      fireEvent.blur(people()[2])
      expect(aside()).toHaveTextContent('usual hours, in your time')
    })

    it('does nothing for your own row', async () => {
      await show()
      fireEvent.mouseEnter(people()[0])
      expect(aside()).toHaveTextContent('usual hours, in your time')
    })

    it('says when there is too little to tell', async () => {
      await show({}, { ...TEAM, activity: [] })
      expect(within(panel()).getByText('Not enough activity yet to tell usual hours')).toBeInTheDocument()
    })
  })
})
