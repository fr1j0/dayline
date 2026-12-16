import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { useRef } from 'react'
import { useDaySlide } from './useDaySlide'

const animate = vi.fn()
let reduced = false
beforeEach(() => {
  reduced = false
  animate.mockReset()
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  vi.unstubAllGlobals()
})

function Board({ day, today = '2026-12-16' }: { day: string | null; today?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useDaySlide(ref, day, today)
  return <div ref={ref}>board</div>
}

const from = () => (animate.mock.lastCall![0] as Keyframe[])[0].transform

describe('useDaySlide', () => {
  it('stays still on first show', () => {
    render(<Board day={null} />)
    expect(animate).not.toHaveBeenCalled()
  })

  it('slides in from the right going to a later day, from the left going earlier, 12px', () => {
    const { rerender } = render(<Board day={null} />)
    rerender(<Board day="2026-12-17" />)
    expect(from()).toBe('translateX(12px)')
    rerender(<Board day="2026-12-15" />)
    expect(from()).toBe('translateX(-12px)')
    // Back to today (null) from an earlier day is a step forward.
    rerender(<Board day={null} />)
    expect(from()).toBe('translateX(12px)')
    expect((animate.mock.lastCall![1] as KeyframeAnimationOptions).duration).toBe(280)
  })

  it('snaps under reduced motion', () => {
    reduced = true
    const { rerender } = render(<Board day={null} />)
    rerender(<Board day="2026-12-17" />)
    expect(animate).not.toHaveBeenCalled()
  })
})
