import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { escapeLayerOpen, useEscape, type EscapeLayer } from './escape'

function Layer({ at, run, on = true }: { at: EscapeLayer; run(e: KeyboardEvent): void | false; on?: boolean }) {
  useEscape(at, on, run)
  return null
}
const esc = (on: Element = document.body) => fireEvent.keyDown(on, { key: 'Escape' })

describe('useEscape', () => {
  it('gives Esc to the topmost open layer alone, whatever order they opened in', () => {
    const [day, card, standup] = [vi.fn(), vi.fn(), vi.fn()]
    const layers = (open: boolean) => <><Layer at="standup" run={standup} on={open} /><Layer at="card" run={card} /><Layer at="day" run={day} /></>
    const { rerender } = render(layers(true))
    expect(escapeLayerOpen('standup')).toBe(true)
    esc()
    expect([day, card, standup].map((f) => f.mock.calls.length)).toEqual([0, 0, 1])
    rerender(layers(false))
    expect(escapeLayerOpen('standup')).toBe(false)
    esc()
    expect([day, card, standup].map((f) => f.mock.calls.length)).toEqual([0, 1, 1])
  })

  it('goes on to the layer below when one passes', () => {
    const [day, card] = [vi.fn(), vi.fn(() => false as const)]
    render(<><Layer at="day" run={day} /><Layer at="card" run={card} /></>)
    esc()
    expect(day).toHaveBeenCalledTimes(1)
  })

  it('leaves Esc to a text field and to an open menu, which answer it themselves', () => {
    const [card, hide] = [vi.fn(), vi.fn()]
    const { container } = render(
      <><Layer at="card" run={card} /><Layer at="window" run={hide} />
        <input onKeyDown={(e) => e.preventDefault()} /><button aria-haspopup="menu" aria-expanded onKeyDown={(e) => e.preventDefault()} /></>,
    )
    esc(container.querySelector('input')!)
    esc(container.querySelector('button')!)
    expect(card).not.toHaveBeenCalled()
    expect(hide).not.toHaveBeenCalled()
  })

  it('gives the page and the window an Esc a text field did not use', () => {
    const hide = vi.fn()
    const { container } = render(<><Layer at="window" run={hide} /><input /></>)
    esc(container.querySelector('input')!)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  it('listens to nothing once every layer has closed', () => {
    const run = vi.fn()
    render(<Layer at="window" run={run} />).unmount()
    esc()
    expect(run).not.toHaveBeenCalled()
  })
})
