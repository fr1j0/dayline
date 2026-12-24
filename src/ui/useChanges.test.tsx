import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOTION } from './motion'
import { HOLD_MS, useChanges, type Shown } from './useChanges'

let seen!: ReturnType<typeof useChanges>
function Panel({ shown, of = 'all' }: { shown: Shown; of?: string }) {
  seen = useChanges(shown, of)
  return <section ref={seen.ref} />
}
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const was = () => Object.fromEntries(seen.was)

let focused = true
let onScreen: ((visible: boolean) => void) | null = null
beforeEach(() => {
  vi.useFakeTimers()
  focused = true
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); onScreen = null })
const focus = (to: boolean) => act(() => { focused = to; window.dispatchEvent(new Event(to ? 'focus' : 'blur')) })
const scrolling = () => vi.stubGlobal('IntersectionObserver', class {
  constructor(tell: (e: { isIntersecting: boolean }[]) => void) { onScreen = (visible) => act(() => tell([{ isIntersecting: visible }])) }
  observe() {}
  disconnect() {}
})

describe('useChanges', () => {
  it('has nothing to show at first, nor on a plain re-render', () => {
    const { rerender } = render(<Panel shown={{ n: '7' }} />)
    expect(was()).toEqual({})
    rerender(<Panel shown={{ n: '7' }} />)
    expect(was()).toEqual({})
  })

  it('says what changed and what it was, null for what is new, and nothing of what went', () => {
    const { rerender } = render(<Panel shown={{ n: '7', kept: 1, gone: 1 }} />)
    rerender(<Panel shown={{ n: '8', kept: 1, fresh: 1 }} />)
    expect(was()).toEqual({ n: '7', fresh: null })
  })

  it('holds a change, fades it, then forgets it', () => {
    const { rerender } = render(<Panel shown={{ n: '7' }} />)
    rerender(<Panel shown={{ n: '8' }} />)
    wait(HOLD_MS - 1)
    expect(seen.fading).toBe(false)
    wait(1)
    expect(seen.fading).toBe(true)
    expect(was()).toEqual({ n: '7' })
    wait(MOTION.glow)
    expect(was()).toEqual({})
    expect(seen.fading).toBe(false)
  })

  it('keeps the first value while more changes land, and holds again from the last', () => {
    const { rerender } = render(<Panel shown={{ n: '7' }} />)
    rerender(<Panel shown={{ n: '8' }} />)
    wait(HOLD_MS - 1)
    rerender(<Panel shown={{ n: '9' }} />)
    wait(HOLD_MS - 1)
    expect(was()).toEqual({ n: '7' })
    expect(seen.fading).toBe(false)
    rerender(<Panel shown={{ n: '7' }} />)
    expect(was()).toEqual({})
  })

  it('waits for the window to be the one in use, starting over each time it is left', () => {
    focused = false
    const { rerender } = render(<Panel shown={{ n: '7' }} />)
    rerender(<Panel shown={{ n: '8' }} />)
    wait(HOLD_MS * 10)
    expect(seen.fading).toBe(false)
    focus(true)
    wait(HOLD_MS - 1)
    focus(false)
    wait(HOLD_MS)
    focus(true)
    wait(HOLD_MS - 1)
    expect(seen.fading).toBe(false)
    wait(1)
    expect(seen.fading).toBe(true)
  })

  it('waits until the panel is on screen', () => {
    scrolling()
    const { rerender } = render(<Panel shown={{ n: '7' }} />)
    rerender(<Panel shown={{ n: '8' }} />)
    onScreen!(false)
    wait(HOLD_MS * 10)
    expect(seen.fading).toBe(false)
    onScreen!(true)
    wait(HOLD_MS)
    expect(seen.fading).toBe(true)
  })

  it('takes no change of what the user chose to see for news', () => {
    const { rerender } = render(<Panel shown={{ n: '7' }} />)
    rerender(<Panel shown={{ n: '2' }} of="acme" />)
    expect(was()).toEqual({})
    rerender(<Panel shown={{ n: '3' }} of="acme" />)
    expect(was()).toEqual({ n: '2' })
  })
})
