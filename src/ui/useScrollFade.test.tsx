import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { useScrollFade } from './useScrollFade'

function Scroller({ axis }: { axis?: 'x' | 'y' }) {
  const ref = useScrollFade<HTMLDivElement>(axis)
  return <div data-testid="s" className="scroller" ref={ref}><div>content</div></div>
}

/** jsdom does no layout: give the scroller its sizes by hand. */
function size(el: HTMLElement, box: Record<string, number>) {
  for (const [k, v] of Object.entries(box)) Object.defineProperty(el, k, { configurable: true, value: v, writable: true })
}

describe('useScrollFade', () => {
  it('marks more content below, above, or both as the scroller moves', () => {
    const { getByTestId, rerender } = render(<Scroller />)
    const el = getByTestId('s')
    size(el, { scrollHeight: 1000, clientHeight: 400, scrollTop: 0 })
    fireEvent.scroll(el)
    expect(el).toHaveClass('scroller', 'more-below')
    expect(el).not.toHaveClass('more-above')

    el.scrollTop = 300
    fireEvent.scroll(el)
    expect(el).toHaveClass('more-above', 'more-below')

    el.scrollTop = 600
    fireEvent.scroll(el)
    expect(el).toHaveClass('more-above')
    expect(el).not.toHaveClass('more-below')
    rerender(<Scroller />)
    expect(el).toHaveClass('scroller', 'more-above')
  })

  it('marks nothing when everything fits', () => {
    const { getByTestId } = render(<Scroller />)
    const el = getByTestId('s')
    size(el, { scrollHeight: 400, clientHeight: 400, scrollTop: 0 })
    fireEvent.scroll(el)
    expect(el.className).toBe('scroller')
  })

  it('works sideways, with more-left and more-right', () => {
    const { getByTestId } = render(<Scroller axis="x" />)
    const el = getByTestId('s')
    size(el, { scrollWidth: 900, clientWidth: 500, scrollLeft: 0 })
    fireEvent.scroll(el)
    expect(el).toHaveClass('more-right')
    el.scrollLeft = 400
    fireEvent.scroll(el)
    expect(el).toHaveClass('more-left')
    expect(el).not.toHaveClass('more-right')
  })
})

describe('useScrollFade cleanup', () => {
  it('removes its listener and stops its observers on unmount and when the element is swapped', () => {
    const disconnects: string[] = []
    class FakeResize {
      observe() {}
      disconnect() { disconnects.push('resize') }
    }
    vi.stubGlobal('ResizeObserver', FakeResize)
    const mutation = vi.spyOn(MutationObserver.prototype, 'disconnect').mockImplementation(() => { disconnects.push('mutation') })
    function Swap({ which }: { which: string }) {
      const ref = useScrollFade<HTMLDivElement>()
      return <div key={which} data-testid={which} ref={ref}><div>content</div></div>
    }
    const { getByTestId, rerender, unmount } = render(<Swap which="a" />)
    const first = getByTestId('a')
    const removed = vi.spyOn(first, 'removeEventListener')
    disconnects.length = 0
    rerender(<Swap which="b" />)
    expect(removed).toHaveBeenCalledWith('scroll', expect.any(Function))
    expect(disconnects).toEqual(expect.arrayContaining(['resize', 'mutation']))

    const second = getByTestId('b')
    const removedSecond = vi.spyOn(second, 'removeEventListener')
    disconnects.length = 0
    unmount()
    expect(removedSecond).toHaveBeenCalledWith('scroll', expect.any(Function))
    expect(disconnects).toEqual(expect.arrayContaining(['resize', 'mutation']))
    mutation.mockRestore()
    vi.unstubAllGlobals()
  })
})
