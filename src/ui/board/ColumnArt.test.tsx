import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Board, RowKind } from '../../domain/types'
import { board } from '../../preview/fixtures'
import { BoardView } from './BoardView'

const ALL: RowKind[] = ['bugs', 'work', 'reviews']
/** Where the groups end and where the artwork starts, as the web view would lay them out. */
const at = { gap: 200, art: 300 }
let resized: (() => void)[] = []
let reduced = false

beforeEach(() => {
  vi.useFakeTimers()
  at.gap = 200
  at.art = 300
  resized = []
  reduced = false
  vi.stubGlobal('ResizeObserver', class { constructor(run: () => void) { resized.push(run) } observe() {} disconnect() {} })
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced-motion') && reduced, addEventListener() {}, removeEventListener() {} }))
  // Loads at once, as from the app's own files.
  vi.stubGlobal('Image', class { onload: (() => void) | null = null; set src(_: string) { this.onload?.() } })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const top = this.classList.contains('art-gap') ? at.gap : this.classList.contains('art') ? at.art : 0
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON() {} }
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete document.documentElement.dataset.theme
})

const show = (props: Partial<Parameters<typeof BoardView>[0]> = {}) => render(<BoardView board={board} onOpen={() => {}} foldedGroups={ALL} {...props} />)
const arts = (root: HTMLElement) => [...root.querySelectorAll('.art')]
const shown = (root: HTMLElement) => arts(root).filter((a) => a.classList.contains('on')).length
const pictures = (root: HTMLElement) => arts(root).map((a) => a.querySelector('img')!.getAttribute('src')!)
const moving = (src: string) => src.includes('.avif')

describe('the artwork under a column’s groups', () => {
  it('fills each column whose groups are all folded, with its title and tagline', () => {
    const { container } = show()
    expect(shown(container)).toBe(3)
    const text = (col: string) => within(screen.getByRole('region', { name: col }))
    text('Next').getByText('Everything’s lined up.')
    text('Next').getByText('Ready when you are.')
    text('In progress').getByText('Small steps keep things moving.')
    text('In progress').getByText('Focus on what’s next.')
    text('Done this week').getByText('Progress feels good.')
    text('Done this week').getByText('Enjoy the breathing room.')
  })

  it('stays with a group open while it still fits, and goes when the cards need its room', () => {
    const { container } = show({ foldedGroups: ['bugs', 'reviews'] })
    expect(shown(container)).toBe(3)
    at.gap = 420
    act(() => resized.forEach((run) => run()))
    expect(shown(container)).toBe(0)
  })

  it('goes on moving as it fades out, and does not start over when it comes straight back', () => {
    const { container } = show()
    const before = pictures(container)
    at.gap = 420
    act(() => resized.forEach((run) => run()))
    expect(pictures(container)).toEqual(before)
    at.gap = 200
    act(() => resized.forEach((run) => run()))
    expect(pictures(container)).toEqual(before)
  })

  it('stays away when turned off', () => {
    expect(arts(show({ artworks: false }).container)).toEqual([])
  })

  it('shows only where it fits below the groups, as they or the window change', () => {
    at.gap = 299
    const { container } = show()
    expect(arts(container)).toHaveLength(3)
    expect(shown(container)).toBe(0)
    at.gap = 200
    act(() => resized.forEach((run) => run()))
    expect(shown(container)).toBe(3)
  })

  it('leaves an empty column to say why it is empty, without a title of its own', () => {
    const none = { next: [], progress: [], done: [] }
    const empty: Board = { ...board, cells: { bugs: none, work: none, reviews: none } }
    const { container } = show({ board: empty, foldedGroups: [] })
    expect(arts(container)).toHaveLength(3)
    expect(screen.getAllByText('Nothing here')).toHaveLength(3)
    expect(screen.queryByText('Progress feels good.')).toBeNull()
  })

  it('plays twice, rests, and plays again under the pointer', () => {
    const { container } = show()
    expect(pictures(container).map(moving)).toEqual([true, true, true])
    act(() => { vi.advanceTimersByTime(12_000) })
    expect(pictures(container).some(moving)).toBe(false)
    fireEvent.pointerEnter(arts(container)[2])
    expect(pictures(container).map(moving)).toEqual([false, false, true])
    act(() => { vi.advanceTimersByTime(12_000) })
    expect(pictures(container).some(moving)).toBe(false)
  })

  it('plays again when Dayline opens', () => {
    const { container } = show()
    act(() => { vi.advanceTimersByTime(12_000) })
    const state = vi.spyOn(document, 'visibilityState', 'get')
    act(() => { state.mockReturnValue('hidden'); document.dispatchEvent(new Event('visibilitychange')) })
    act(() => { state.mockReturnValue('visible'); document.dispatchEvent(new Event('visibilitychange')) })
    expect(pictures(container).map(moving)).toEqual([true, true, true])
  })

  it('never moves under reduced motion, nor out of sight', () => {
    reduced = true
    const first = show()
    fireEvent.pointerEnter(arts(first.container)[0])
    expect(pictures(first.container).some(moving)).toBe(false)
    first.unmount()
    reduced = false
    at.gap = 299
    expect(pictures(show().container).map(moving)).toEqual([false, false, false])
  })

  it('has its own pictures for the light theme, and follows a change of theme', async () => {
    document.documentElement.dataset.theme = 'light'
    const { container } = show()
    expect(pictures(container)).toHaveLength(3)
    expect(pictures(container).every((s) => s.includes('light'))).toBe(true)
    await act(async () => { document.documentElement.dataset.theme = 'dark' })
    expect(pictures(container).every((s) => s.includes('dark'))).toBe(true)
  })
})
