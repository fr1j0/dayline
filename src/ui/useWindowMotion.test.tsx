import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { useCrossfade, useWindowMotion } from './useWindowMotion'

const events = vi.hoisted(() => ({ handlers: new Map<string, Set<() => void>>() }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, handler: () => void) => {
    if (!events.handlers.has(name)) events.handlers.set(name, new Set())
    events.handlers.get(name)!.add(handler)
    return () => { events.handlers.get(name)?.delete(handler) }
  },
}))
const emit = (name: string) => { for (const h of events.handlers.get(name) ?? []) h() }

const animate = vi.fn()
let reduced = false
beforeEach(() => {
  reduced = false
  animate.mockReset()
  animate.mockImplementation(() => ({ onfinish: null, oncancel: null, cancel: vi.fn() }))
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  vi.unstubAllGlobals()
  events.handlers.clear()
})

function Window({ expanded }: { expanded: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  useWindowMotion(root, expanded)
  return <div ref={root}>{expanded ? <div className="dd-x">Board</div> : <div className="yd">Your day</div>}</div>
}

const framesOn = (cls: string) => animate.mock.calls
  .filter((_, i) => (animate.mock.contexts[i] as HTMLElement).classList.contains(cls)).map((c) => c[0] as Keyframe[])

describe('useWindowMotion', () => {
  it('grows the page from the menu bar each time the dropdown shows: scale .97 to 1 and a fade, about 180ms', async () => {
    const { container } = render(<Window expanded={false} />)
    await act(async () => {})
    expect(animate).not.toHaveBeenCalled()
    act(() => emit('dropdown-shown'))
    const root = container.firstElementChild as HTMLElement
    expect(animate.mock.contexts[0]).toBe(root)
    expect(animate.mock.calls[0][0]).toEqual([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }])
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: 180 })
    expect(root.style.transformOrigin).toMatch(/^50% 0(px)?$/)
  })

  it('crossfades between Your day and the full app, so the window never shows empty', () => {
    const { container, rerender } = render(<Window expanded={false} />)
    rerender(<Window expanded />)
    const ghost = container.querySelector('[data-flip-ghost]') as HTMLElement
    expect(ghost).toHaveTextContent('Your day')
    expect(ghost).toHaveAttribute('aria-hidden', 'true')
    expect(framesOn('yd')[0]).toEqual([{ opacity: 1 }, { opacity: 0 }])
    expect(framesOn('dd-x')[0]).toEqual([{ opacity: 0 }, { opacity: 1 }])
  })

  it('grows on a show that only the page sees, through the one show listener, and once for a show sending both', async () => {
    let visibility: DocumentVisibilityState = 'hidden'
    const spy = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    render(<Window expanded={false} />)
    await act(async () => {})
    visibility = 'visible'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(animate).toHaveBeenCalledTimes(1)
    // The same show's event, just after, does not grow it twice.
    act(() => emit('dropdown-shown'))
    expect(animate).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('does not grow again on a show while the page stayed visible and focused', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    render(<Window expanded={false} />)
    await act(async () => {})
    act(() => emit('dropdown-shown'))
    expect(animate).toHaveBeenCalledTimes(1)
    act(() => emit('dropdown-shown'))
    expect(animate).toHaveBeenCalledTimes(1)
    act(() => { window.dispatchEvent(new Event('blur')) })
    act(() => emit('dropdown-shown'))
    expect(animate).toHaveBeenCalledTimes(2)
    vi.mocked(document.hasFocus).mockRestore()
  })

  it('keeps the scrolled place of the old view in its ghost, so the crossfade does not jump', () => {
    const scroll = new WeakMap<Element, number>()
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true, get() { return scroll.get(this) ?? 0 }, set(v: number) { scroll.set(this, v) },
    })
    try {
      function Scrolled({ expanded }: { expanded: boolean }) {
        const root = useRef<HTMLDivElement>(null)
        useWindowMotion(root, expanded)
        return <div ref={root}>{expanded
          ? <div className="dd-x">Board</div>
          : <div className="yd"><div className="lanes"><p>Row</p></div></div>}</div>
      }
      const { container, rerender } = render(<Scrolled expanded={false} />)
      ;(container.querySelector('.lanes') as HTMLElement).scrollTop = 120
      rerender(<Scrolled expanded />)
      const ghostLanes = container.querySelector('[data-flip-ghost] .lanes') as HTMLElement
      expect(ghostLanes.scrollTop).toBe(120)
    } finally {
      Object.defineProperty(Element.prototype, 'scrollTop', desc)
    }
  })

  it('crossfades Board and Table the same way, over --t-med', () => {
    function Content({ view }: { view: 'board' | 'table' }) {
      const root = useRef<HTMLDivElement>(null)
      useCrossfade(root, view)
      return <div ref={root}>{view === 'board' ? <div className="board">Board</div> : <div className="tw">Table</div>}</div>
    }
    const { container, rerender } = render(<Content view="board" />)
    expect(animate).not.toHaveBeenCalled()
    rerender(<Content view="table" />)
    expect(container.querySelector('[data-flip-ghost]')).toHaveTextContent('Board')
    expect(framesOn('board')[0]).toEqual([{ opacity: 1 }, { opacity: 0 }])
    expect(framesOn('tw')[0]).toEqual([{ opacity: 0 }, { opacity: 1 }])
    expect(animate.mock.calls.every((c) => (c[1] as KeyframeAnimationOptions).duration === 200)).toBe(true)
  })

  it('stays still under reduced motion', async () => {
    reduced = true
    const { container, rerender } = render(<Window expanded={false} />)
    await act(async () => {})
    act(() => emit('dropdown-shown'))
    rerender(<Window expanded />)
    expect(animate).not.toHaveBeenCalled()
    expect(container.querySelector('[data-flip-ghost]')).toBeNull()
  })
})
