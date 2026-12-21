import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { placePopover, usePopoverPlacement } from './placement'

const view = { width: 820, height: 520 }
/** A trigger at `left`, `top`, 80×28. */
const trigger = (left: number, top: number) => ({ left, top, right: left + 80, bottom: top + 28 })

describe('placePopover', () => {
  it('opens below the trigger, on its start edge, by default', () => {
    expect(placePopover(trigger(100, 60), { width: 260, height: 200 }, view, { gap: 6 }))
      .toEqual({ left: 100, top: 94, x: 'start', y: 'below', maxHeight: null })
  })

  it('flips to the end edge when the start edge would run off the window', () => {
    // A gear near the right edge: 700 + 260 > 812, so the menu's right edge meets the trigger's.
    expect(placePopover(trigger(700, 20), { width: 260, height: 200 }, view, { gap: 6 }))
      .toMatchObject({ left: 520, x: 'end' })
  })

  it('keeps a menu on the start edge near the left edge: the Columns button at the left of the header', () => {
    expect(placePopover(trigger(24, 140), { width: 200, height: 260 }, view, { gap: 6 }))
      .toMatchObject({ left: 24, x: 'start' })
  })

  it('clamps inside the window, 8px from its sides, when neither edge fits', () => {
    // 600 wide from a trigger at 300: the start runs off the right, the end off the left.
    expect(placePopover(trigger(300, 60), { width: 600, height: 100 }, view, {})).toMatchObject({ left: 212 })
    expect(placePopover(trigger(10, 60), { width: 900, height: 100 }, view, {})).toMatchObject({ left: 8 })
  })

  it('flips upward when the window cannot fit it below', () => {
    expect(placePopover(trigger(100, 400), { width: 260, height: 200 }, view, { gap: 6 }))
      .toEqual({ left: 100, top: 194, x: 'start', y: 'above', maxHeight: null })
  })

  it('opens above when asked, and flips down when above does not fit', () => {
    expect(placePopover(trigger(24, 480), { width: 420, height: 300 }, view, { gap: 8, prefer: 'above' }))
      .toMatchObject({ top: 172, y: 'above' })
    expect(placePopover(trigger(24, 40), { width: 420, height: 300 }, view, { gap: 8, prefer: 'above' }))
      .toMatchObject({ top: 76, y: 'below' })
  })

  it('takes the roomier side and caps its height there when neither side fits, never covering the trigger', () => {
    // The command bar's suggestions on a 520px window: 106px down, 428px tall; below has 406px, above 46.
    expect(placePopover({ left: 24, top: 60, right: 796, bottom: 100 }, { width: 420, height: 428 }, view, { gap: 6 }))
      .toEqual({ left: 24, top: 106, x: 'start', y: 'below', maxHeight: 406 })
    expect(placePopover(trigger(24, 440), { width: 260, height: 480 }, view, { gap: 6 }))
      .toEqual({ left: 24, top: 8, x: 'start', y: 'above', maxHeight: 426 })
  })
})

describe('usePopoverPlacement', () => {
  it('leaves the opening motion alone when it places a fixed popover again', () => {
    const el = document.createElement('div')
    document.body.appendChild(document.createElement('span')).appendChild(el)
    el.style.position = 'fixed'
    const set: string[] = []
    Object.defineProperty(el.style, 'animation', { get: () => '', set: (v: string) => { set.push(v) } })
    const { unmount } = renderHook(() => usePopoverPlacement({ current: el }, true))
    for (let i = 0; i < 3; i += 1) document.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('resize'))
    expect(el.style.left).not.toBe('')
    expect(set).toEqual([])
    unmount()
    el.parentElement!.remove()
  })
})
