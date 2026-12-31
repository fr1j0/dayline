import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { useRef } from 'react'
import { MOTION } from './motion'
import { useFlip } from './useFlip'

type Frames = Keyframe[]
const animate = vi.fn()
let reduced = false

/** Items stack 40px apart in DOM order; the ghost layer and the host sit at the origin. */
function rect(this: HTMLElement): DOMRect {
  const items = this.parentElement ? [...this.parentElement.children].filter((c) => c.hasAttribute('data-flip')) : []
  const i = items.indexOf(this)
  const top = this.hasAttribute('data-flip') && i >= 0 ? i * 40 : 0
  return { top, left: 0, width: 200, height: 32, right: 200, bottom: top + 32, x: 0, y: top, toJSON() {} } as DOMRect
}

beforeEach(() => {
  reduced = false
  animate.mockReset()
  animate.mockImplementation(() => ({ onfinish: null, oncancel: null, cancel: vi.fn() }))
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(rect)
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function List({ ids, layout, cap, refresh }: { ids: string[]; layout: string; cap?: number; refresh?: string }) {
  const root = useRef<HTMLDivElement>(null)
  useFlip(root, layout, { cap, refreshId: refresh })
  return <div ref={root}>{ids.map((id) => <div key={id} data-flip={id}>{id}</div>)}</div>
}

/** The calls made on elements, as [what the element is, its keyframes]. */
const calls = () => animate.mock.contexts.map((el, i) => [
  (el as HTMLElement).hasAttribute('data-flip-ghost') ? `ghost:${(el as HTMLElement).textContent}` : (el as HTMLElement).getAttribute('data-flip'),
  animate.mock.calls[i][0] as Frames,
] as const)

describe('useFlip', () => {
  it('slides staying elements from their old place by the delta, when the layout key changes', () => {
    const { rerender } = render(<List ids={['a', 'b', 'c']} layout="one" />)
    expect(animate).not.toHaveBeenCalled()
    rerender(<List ids={['c', 'a', 'b']} layout="two" />)
    const moved = Object.fromEntries(calls().map(([id, frames]) => [id, frames[0].transform]))
    // c sat at 80 and now sits at 0: it starts 80px down. a and b each move down one place.
    expect(moved).toEqual({ c: 'translate(0px, 80px)', a: 'translate(0px, -40px)', b: 'translate(0px, -40px)' })
    for (const [, frames] of calls()) expect(frames[1].transform).toBe('none')
  })

  it("keeps its column's tint on a leaving card, whose ghost lies outside the column", () => {
    function Board({ ids }: { ids: string[] }) {
      const root = useRef<HTMLDivElement>(null)
      useFlip(root, ids.join())
      return <div ref={root}><section data-tint="doing">{ids.map((id) => <div key={id} data-flip={id}>{id}</div>)}</section></div>
    }
    const { container, rerender } = render(<Board ids={['a', 'b']} />)
    rerender(<Board ids={['a']} />)
    expect(container.querySelector('[data-flip-ghost]')).toHaveAttribute('data-tint', 'doing')
  })

  it('fades a leaving element out where it was, from a ghost that goes when the fade ends', () => {
    const { rerender, container } = render(<List ids={['a', 'b']} layout="one" />)
    rerender(<List ids={['a']} layout="two" />)
    const ghost = container.querySelector('[data-flip-ghost]') as HTMLElement
    expect(ghost).not.toBeNull()
    expect(ghost).toHaveTextContent('b')
    expect(ghost).toHaveAttribute('aria-hidden', 'true')
    expect(ghost.style.top).toBe('40px')
    const [, frames] = calls().find(([id]) => id === 'ghost:b')!
    expect(frames[0].opacity).toBe(1)
    expect(frames[1]).toMatchObject({ opacity: 0, transform: 'scale(.98)' })
    const anim = animate.mock.results[animate.mock.contexts.indexOf(ghost)].value
    anim.onfinish()
    expect(container.querySelector('[data-flip-ghost]')).toBeNull()
  })

  it('fades an arriving element in', () => {
    const { rerender } = render(<List ids={['a']} layout="one" />)
    rerender(<List ids={['a', 'n']} layout="two" />)
    const [, frames] = calls().find(([id]) => id === 'n')!
    expect(frames[0].opacity).toBe(0)
    expect(frames[1].opacity).toBe(1)
  })

  it('does nothing while the layout key stays the same, so a refresh never slides', () => {
    const { rerender } = render(<List ids={['a', 'b']} layout="one" />)
    rerender(<List ids={['b', 'a', 'c']} layout="one" />)
    expect(animate).not.toHaveBeenCalled()
  })

  it('snaps under reduced motion', () => {
    reduced = true
    const { rerender, container } = render(<List ids={['a', 'b']} layout="one" />)
    rerender(<List ids={['b']} layout="two" />)
    expect(animate).not.toHaveBeenCalled()
    expect(container.querySelector('[data-flip-ghost]')).toBeNull()
  })

  it('animates no more than the cap and snaps the rest', () => {
    const { rerender } = render(<List ids={['a', 'b', 'c', 'd']} layout="one" cap={2} />)
    rerender(<List ids={['d', 'c', 'b', 'a']} layout="two" cap={2} />)
    expect(animate).toHaveBeenCalledTimes(2)
  })

  it('on a refresh, fades what left first, then closes the gap and fades in what arrived', () => {
    const { rerender } = render(<List ids={['a', 'b']} layout="one" refresh="r1" />)
    rerender(<List ids={['b', 'n']} layout="one" refresh="r2" />)
    const delays = Object.fromEntries(calls().map(([id], i) => [id, (animate.mock.calls[i][1] as KeyframeAnimationOptions).delay ?? 0]))
    expect(delays).toEqual({ 'ghost:a': 0, b: MOTION.med, n: MOTION.med })
    // In place: they fade, and neither grow nor shrink.
    for (const [id, frames] of calls()) if (id !== 'b') for (const f of frames) expect(f.transform ?? 'none').toBe('none')
  })

  it('on a refresh with nothing leaving, moves at once', () => {
    const { rerender } = render(<List ids={['a']} layout="one" refresh="r1" />)
    rerender(<List ids={['n', 'a']} layout="one" refresh="r2" />)
    expect(animate.mock.calls.map(([, o]) => (o as KeyframeAnimationOptions).delay ?? 0)).toEqual([0, 0])
  })

  it('on a refresh that changed much of the board, moves nothing', () => {
    const { rerender } = render(<List ids={['a']} layout="one" refresh="r1" />)
    rerender(<List ids={['a', ...'bcdefghij']} layout="one" refresh="r2" />)
    expect(animate).not.toHaveBeenCalled()
  })
})
