import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import type { Board, Card, Lane, PullSignal, RowKind, WorkItem } from '../../domain/types'
import { briefText, writeBrief } from '../../rules/brief'
import { BriefView, briefCardOpen, useBrief } from './Brief'

const visibility = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

const events = vi.hoisted(() => ({ handlers: new Map<string, Set<() => void>>() }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, handler: () => void) => {
    if (!events.handlers.has(name)) events.handlers.set(name, new Set())
    events.handlers.get(name)!.add(handler)
    return () => { events.handlers.get(name)!.delete(handler) }
  },
}))
const emit = (name: string) => { for (const h of events.handlers.get(name) ?? []) h() }

// Invented data. Wednesday 16 December 2026, 09:41 local (+07:00).
const now = new Date(2026, 11, 16, 9, 41)

function card(row: RowKind, lane: Lane, number: number, title: string, over: {
  due?: string; pulls?: PullSignal[]; kind?: 'issue' | 'pr'; requestedBy?: string
} = {}): Card {
  const item: WorkItem = {
    id: `I_${number}`, kind: over.kind ?? 'issue', number, repo: 'acme/app', title,
    url: `https://github.com/acme/app/${over.kind === 'pr' ? 'pull' : 'issues'}/${number}`, state: 'open',
    closedReason: null, closedAt: null, updatedAt: '2026-12-15T10:00:00Z', issueType: row === 'bugs' ? 'Bug' : null,
    labels: [], reasons: ['assigned'],
    projectValues: [{
      projectId: 'P_a', updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null,
      targetDate: over.due ?? null, priority: null,
    }],
    parentId: null, subIssues: [], subIssuesTotal: 0, pulls: over.pulls ?? [], people: [],
  }
  return {
    key: item.id, item, row, lane, isBug: row === 'bugs', project: { id: 'P_a', title: 'Acme App', colorIndex: 0 },
    alsoIn: 0, parent: null, signal: null, requestedBy: row === 'reviews' ? over.requestedBy ?? null : undefined,
  }
}
const lanes = (): Record<Lane, Card[]> => ({ next: [], progress: [], done: [] })
function board(cards: Card[], day: Board['day'] = null): Board {
  const cells: Board['cells'] = { bugs: lanes(), work: lanes(), reviews: lanes() }
  for (const c of cards) cells[c.row][c.lane].push(c)
  return {
    mode: { kind: 'week', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], todayIndex: 2, doneSince: '2026-12-09' },
    cells, needsYou: 0, generatedAt: now.toISOString(), day,
  }
}

const pull: PullSignal = {
  number: 525, url: 'https://github.com/acme/app/pull/525', state: 'open', isDraft: false, checks: 'fail', reviewDecision: null,
}
const cards = [
  card('bugs', 'next', 412, 'Export button stays disabled after save', { due: '2026-12-15' }),
  card('work', 'progress', 88, 'Invite screen', { pulls: [pull] }),
  card('work', 'next', 398, 'Onboarding copy'),
]
const brief = writeBrief(board(cards), now)

describe('BriefView', () => {
  beforeEach(() => { events.handlers.clear() })
  afterEach(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }) })
  const setup = () => {
    const onOpen = vi.fn()
    const onRest = vi.fn()
    const onOpened = vi.fn()
    render(<><BriefView brief={brief} onOpen={onOpen} onRest={onRest} onOpened={onOpened} /><button type="button">After</button></>)
    return { onOpen, onRest, onOpened }
  }
  // The references in the text; the inline card's own title button has the same name.
  const ref = (n: number) => within(document.querySelector<HTMLElement>('.bf-text')!).getByRole('button', { name: new RegExp(`^#${n} `) })
  const cardControls = () => [...document.querySelectorAll<HTMLElement>('.bf-card button')]
  const tab = (shift = false) => fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: shift })

  it('reads the sentences, each reference the number and a short title, focusable in order', () => {
    setup()
    const region = screen.getByRole('region', { name: 'Brief' })
    // No full stop straight after a fragment cut with an ellipsis.
    expect(region.querySelector('.bf-text')).toHaveTextContent(
      "Start with #412 Export button stays… It's a bug, and it was due yesterday. Then fix the checks on #88 Invite screen.",
    )
    expect(ref(412)).toHaveTextContent('#412 Export button stays…')
    expect(ref(412).tagName).toBe('BUTTON')
    expect(ref(412)).toHaveAttribute('aria-expanded', 'false')
    const refs = [...region.querySelectorAll('.bf-ref')]
    expect(refs.map((r) => r.textContent)).toEqual(['#412 Export button stays…', '#88 Invite screen'])
  })

  it('says when it was written in the local time format, and counts everything else', () => {
    const { onRest } = setup()
    const at = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(now)
    expect(screen.getByText(`Written at ${at}`)).toBeInTheDocument()
    const rest = screen.getByRole('button', { name: /^Everything else/ })
    expect(rest).toHaveTextContent('Everything else 1')
    fireEvent.click(rest)
    expect(onRest).toHaveBeenCalledTimes(1)
  })

  it('opens nothing on focus: tabbing through every reference leaves the brief as it is', () => {
    const { onOpened } = setup()
    for (const n of [412, 88]) {
      act(() => ref(n).focus())
      expect(ref(n)).toHaveAttribute('aria-expanded', 'false')
    }
    expect(screen.getByRole('region', { name: 'Brief' })).not.toHaveAttribute('data-open')
    expect(onOpened).not.toHaveBeenCalled()
  })

  // A button turns Enter and Space into a click; jsdom does not, so the click stands for all three.
  it('opens the item inline on activation, with its actions, and dims the rest of the brief', () => {
    const { onOpen, onOpened } = setup()
    const region = screen.getByRole('region', { name: 'Brief' })
    fireEvent.click(ref(88))
    expect(onOpened).toHaveBeenCalledTimes(1)
    expect(ref(88)).toHaveAttribute('aria-expanded', 'true')
    expect(region).toHaveAttribute('data-open')
    expect(briefCardOpen()).toBe(true)
    const inline = document.getElementById(ref(88).getAttribute('aria-controls')!)!
    expect(inline).toHaveTextContent('Invite screen')
    fireEvent.click(screen.getByRole('button', { name: 'Open on GitHub' }))
    expect(onOpen).toHaveBeenLastCalledWith('https://github.com/acme/app/issues/88')
    fireEvent.click(screen.getByRole('button', { name: 'Open the pull request' }))
    expect(onOpen).toHaveBeenLastCalledWith('https://github.com/acme/app/pull/525')
  })

  it.each([412, 88])('takes Tab from open reference #%i into its card, Shift-Tab back, and on to the next reference', (n) => {
    setup()
    act(() => ref(n).focus())
    fireEvent.click(ref(n))
    tab()
    const controls = cardControls()
    expect(controls.length).toBeGreaterThan(1)
    expect(document.activeElement).toBe(controls[0])
    tab(true)
    expect(document.activeElement).toBe(ref(n))
    tab()
    act(() => controls[controls.length - 1].focus())
    tab()
    // After the card, the reference after the open one; after the last, Tab goes on as usual.
    if (n === 412) expect(document.activeElement).toBe(ref(88))
    else expect(document.activeElement).toBe(controls[controls.length - 1])
  })

  it('keeps one open at a time, and offers no pull request when there is none', () => {
    setup()
    fireEvent.click(ref(88))
    fireEvent.click(ref(412))
    expect(ref(412)).toHaveAttribute('aria-expanded', 'true')
    expect(ref(88)).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Open the pull request' })).toBeNull()
  })

  it('closes on Esc, before anything else hears it, and gives focus back to the reference', () => {
    setup()
    const later = vi.fn()
    document.addEventListener('keydown', later)
    act(() => ref(412).focus())
    fireEvent.click(ref(412))
    act(() => screen.getByRole('button', { name: 'Open on GitHub' }).focus())
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(ref(412)).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(ref(412))
    expect(briefCardOpen()).toBe(false)
    expect(later).not.toHaveBeenCalled()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(later).toHaveBeenCalledTimes(1)
    document.removeEventListener('keydown', later)
  })

  it('lets go of a focused reference when the window hides, and a show does not reopen a card', async () => {
    setup()
    await act(async () => {})
    act(() => ref(412).focus())
    fireEvent.click(ref(412))
    act(() => { window.dispatchEvent(new Event('blur')) })
    expect(document.activeElement).not.toBe(ref(412))
    act(() => { visibility('hidden') })
    act(() => { emit('dropdown-shown'); visibility('visible') })
    expect(ref(412)).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('region', { name: 'Brief' })).not.toHaveAttribute('data-open')
  })

  it('leaves J and K alone', () => {
    setup()
    act(() => ref(412).focus())
    const e = new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true })
    ref(412).dispatchEvent(e)
    expect(e.defaultPrevented).toBe(false)
  })
})

describe('useBrief', () => {
  beforeEach(() => { events.handlers.clear() })
  let time = now.getTime()
  const clock = () => new Date(time)
  beforeEach(() => { time = now.getTime() })

  const first = () => board([card('work', 'next', 398, 'Onboarding copy')])
  const refreshed = () => board([card('work', 'next', 401, 'Plain task', { due: '2026-12-16' })])
  const later = () => board([card('work', 'next', 402, 'Another task', { due: '2026-12-16' })])

  it('writes on the first board, keeps the text when a refresh lands, and rewrites on a show', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: null as Board | null } })
    expect(result.current.brief).toBeNull()
    rerender({ b: first() })
    expect(briefText(result.current.brief!)).toEqual(['Nothing is on fire. Next up is #398.'])
    await act(async () => {})
    rerender({ b: refreshed() })
    expect(briefText(result.current.brief!)).toEqual(['Nothing is on fire. Next up is #398.'])
    act(() => emit('dropdown-shown'))
    expect(briefText(result.current.brief!)).toEqual(["Start with #401. It's due today."])
  })

  it('takes the first refresh landing within 5 seconds of a show, and no later one', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: first() } })
    await act(async () => {})
    act(() => emit('dropdown-shown'))
    time += 4_000
    rerender({ b: refreshed() })
    expect(briefText(result.current.brief!)).toEqual(["Start with #401. It's due today."])
    time += 500
    rerender({ b: later() })
    expect(briefText(result.current.brief!)).toEqual(["Start with #401. It's due today."])
  })

  it('keeps the brief when the refresh lands after 5 seconds', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: first() } })
    await act(async () => {})
    act(() => emit('dropdown-shown'))
    time += 6_000
    rerender({ b: refreshed() })
    expect(briefText(result.current.brief!)).toEqual(['Nothing is on fire. Next up is #398.'])
  })

  it('keeps the brief when a reference was opened since the show', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: first() } })
    await act(async () => {})
    act(() => emit('dropdown-shown'))
    act(() => result.current.opened())
    time += 1_000
    rerender({ b: refreshed() })
    expect(briefText(result.current.brief!)).toEqual(['Nothing is on fire. Next up is #398.'])
  })

  it('rewrites on the refresh a manual refresh brings, at any time after a show, unless a reference is open', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: first() } })
    await act(async () => {})
    time += 60_000
    act(() => result.current.manual())
    rerender({ b: refreshed() })
    expect(briefText(result.current.brief!)).toEqual(["Start with #401. It's due today."])
    // Only the refresh it asked for: the next one leaves the brief alone.
    rerender({ b: later() })
    expect(briefText(result.current.brief!)).toEqual(["Start with #401. It's due today."])
    // With a reference open, a manual refresh keeps the text the user is reading.
    const box = document.createElement('div')
    box.className = 'bf'
    box.setAttribute('data-open', '')
    document.body.append(box)
    try {
      act(() => result.current.manual())
      rerender({ b: first() })
      expect(briefText(result.current.brief!)).toEqual(["Start with #401. It's due today."])
    } finally {
      box.remove()
    }
  })

  it('disarms when the manual refresh fails or is paused: the next timer board leaves the brief alone', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: first() } })
    await act(async () => {})
    time += 60_000
    act(() => result.current.manual())
    act(() => result.current.manualMissed())
    rerender({ b: refreshed() })
    expect(briefText(result.current.brief!)).toEqual(['Nothing is on fire. Next up is #398.'])
  })

  it('still takes the refresh landing within 5 seconds of a show when a manual one is asked too', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: first() } })
    await act(async () => {})
    act(() => emit('dropdown-shown'))
    act(() => result.current.manual())
    time += 1_000
    rerender({ b: refreshed() })
    expect(briefText(result.current.brief!)).toEqual(["Start with #401. It's due today."])
  })

  it('writes only from today\'s board: a show while browsing another day keeps the last brief', async () => {
    const { result, rerender } = renderHook(({ b }) => useBrief(b, clock), { initialProps: { b: first() } })
    await act(async () => {})
    rerender({ b: board([card('work', 'next', 1, 'Other')], { date: '2026-12-15', kind: 'past' }) })
    act(() => emit('dropdown-shown'))
    expect(briefText(result.current.brief!)).toEqual(['Nothing is on fire. Next up is #398.'])
  })
})
