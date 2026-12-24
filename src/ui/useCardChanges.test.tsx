import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { board } from '../preview/fixtures'
import type { Board } from '../domain/types'
import type { BoardNews } from '../rules/changed'
import { MOTION } from './motion'
import { useCardChanges } from './useCardChanges'
import { HOLD_MS } from './useChanges'

const [first, ...others] = board.cells.bugs.next
/** The board with its first bug started: from Next to In progress. */
const started: Board = {
  ...board, cells: { ...board.cells, bugs: { ...board.cells.bugs, next: others, progress: [{ ...first, lane: 'progress' }, ...board.cells.bugs.progress] } },
}
/** The board without its first bug. */
const without: Board = { ...board, cells: { ...board.cells, bugs: { ...board.cells.bugs, next: others } } }
const news = (b: Board, id: string, over: Partial<BoardNews> = {}): BoardNews => ({ board: b, id, of: 'mine', asked: 'a', ...over })
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
let focused = true

beforeEach(() => {
  vi.useFakeTimers()
  focused = true
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const start = (from: BoardNews | null, seen = true) =>
  renderHook(({ n, s }: { n: BoardNews | null; s: boolean }) => useCardChanges(n, s), { initialProps: { n: from, s: seen } })
const keys = (h: ReturnType<typeof start>) => [...h.result.current.changes.keys()]

describe('useCardChanges', () => {
  it('marks what a refresh changed, holds it, fades it, then forgets it', () => {
    const h = start(news(board, 'r1'))
    expect(keys(h)).toEqual([])
    h.rerender({ n: news(started, 'r2'), s: true })
    expect(h.result.current.changes.get(first.key)).toMatchObject({ from: 'next' })
    wait(HOLD_MS - 1)
    expect(h.result.current.fading).toBe(false)
    wait(1)
    expect(h.result.current.fading).toBe(true)
    wait(MOTION.glow)
    expect(keys(h)).toEqual([])
    expect(h.result.current.fading).toBe(false)
  })

  it('marks nothing on the first board, or when the same data is shown another way', () => {
    const h = start(null)
    h.rerender({ n: news(board, 'r1'), s: true })
    h.rerender({ n: news(started, 'r1'), s: true })
    expect(keys(h)).toEqual([])
    // And the refresh after it compares with the board as it was shown then.
    h.rerender({ n: news(started, 'r2'), s: true })
    expect(keys(h)).toEqual([])
  })

  it('marks nothing a setting brought in, though its fetch lands later', () => {
    const h = start(news(without, 'r1'))
    h.rerender({ n: news(without, 'r1', { asked: 'b' }), s: true })
    h.rerender({ n: news(board, 'r2', { asked: 'b' }), s: true })
    expect(keys(h)).toEqual([])
    h.rerender({ n: news(started, 'r3', { asked: 'b' }), s: true })
    expect(keys(h)).toEqual([first.key])
  })

  it('marks nothing when the whole board first lands beside my work', () => {
    const h = start(news(without, 'r1'))
    h.rerender({ n: news(board, 'r1+', { of: 'whole' }), s: true })
    expect(keys(h)).toEqual([])
  })

  it('waits while the board is not on screen or the window is not in use', () => {
    const h = start(news(board, 'r1'), false)
    h.rerender({ n: news(started, 'r2'), s: false })
    wait(HOLD_MS * 3)
    focused = false
    h.rerender({ n: news(started, 'r2'), s: true })
    wait(HOLD_MS * 3)
    expect(h.result.current.fading).toBe(false)
    focused = true
    act(() => { window.dispatchEvent(new Event('focus')) })
    wait(HOLD_MS)
    expect(h.result.current.fading).toBe(true)
  })
})
