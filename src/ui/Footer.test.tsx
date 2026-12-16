import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { AppFooter, pausedLabel, RefreshButton, type AppFooterProps, type RefreshControl } from './Footer'

const control = (over: Partial<RefreshControl> = {}): RefreshControl => ({ phase: 'idle', failures: 0, refused: 0, run: () => {}, paused: null, ...over })
const props = (over: Partial<AppFooterProps> = {}): AppFooterProps => ({
  refresh: control(), notice: null, cardSize: 'medium', onCardSize: () => {},
  ...over,
})
const refreshButton = () => screen.getByRole('button', { name: /^Refresh|^Up to date|paused/ })

describe('AppFooter', () => {
  it('is one line: Refresh on the left, the size control and key hints on the right; no update time', () => {
    const { container } = render(<AppFooter {...props()} />)
    const footer = container.querySelector('footer.app-ft')!
    expect(footer).not.toHaveTextContent('Updated')
    expect(footer).not.toHaveTextContent('Not updated yet')
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
    const hints = [...footer.querySelectorAll('.ft-keys > span')].map((h) => h.textContent)
    expect(hints).toEqual(['⌘K / Filter', 'J K Move', '⌘Q Quit'])
    expect(footer.querySelectorAll('.ft-keys kbd').length).toBeGreaterThanOrEqual(4)
    // Hints, not buttons.
    expect(footer.querySelector('.ft-keys button')).toBeNull()
    const group = screen.getByRole('group', { name: 'Card size' })
    expect(group.compareDocumentPosition(footer.querySelector('.ft-keys')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the offline note beside Refresh when no banner says it', () => {
    const { container } = render(<AppFooter {...props({ notice: { kind: 'offline', since: '2026-12-16T03:20:00Z' } })} />)
    expect(container).toHaveTextContent('Offline, showing data from 10:20')
  })

  it('says offline once: not in the footer when the header banner already does', () => {
    const { container } = render(<AppFooter {...props({
      notice: { kind: 'offline', since: '2026-12-16T03:20:00Z' }, noticeInBanner: true,
    })} />)
    expect(container).not.toHaveTextContent('Offline')
  })
})

describe('RefreshButton', () => {
  it('reads Refresh with the sync icon, and refreshes on a click', () => {
    const run = vi.fn()
    render(<RefreshButton control={control({ run })} />)
    const button = screen.getByRole('button', { name: 'Refresh' })
    expect(button).toHaveAttribute('title', 'Refresh (⌘R)')
    expect(button.querySelector('.sync-i svg')).not.toBeNull()
    fireEvent.click(button)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('reserves the widest of its labels, so a new label moves nothing', () => {
    render(<RefreshButton control={control()} />)
    const ghosts = [...refreshButton().querySelectorAll('.stable-v')].map((g) => g.textContent)
    expect(ghosts).toEqual(['Refresh', 'Refreshing…', 'Up to date'])
  })

  it('is busy while the fetch runs: aria-busy, "Refreshing…", and a click does nothing more', () => {
    const run = vi.fn()
    render(<RefreshButton control={control({ run, phase: 'busy' })} />)
    const button = screen.getByRole('button', { name: 'Refreshing…' })
    expect(button).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(button)
    expect(run).not.toHaveBeenCalled()
  })

  it('says "Up to date" with a check, in the success ink, once it lands', () => {
    render(<RefreshButton control={control({ phase: 'done' })} />)
    const button = screen.getByRole('button', { name: 'Up to date' })
    expect(button).toHaveClass('ft-refresh', 'done')
    expect(button).not.toHaveAttribute('aria-busy')
    expect(button.querySelector('.rf-check svg')).not.toBeNull()
  })

  it('pauses while GitHub rate-limits, and says until when; a click is passed on, to be refused', () => {
    const run = vi.fn()
    const paused = 'Refresh paused until 14:05: GitHub rate limit reached'
    render(<RefreshButton control={control({ run, paused })} />)
    const button = screen.getByRole('button', { name: paused })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('title', paused)
    fireEvent.click(button)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('answers a refused refresh (⌘R or a click while paused) by announcing the pause politely', () => {
    const paused = 'Refresh paused until 14:05: GitHub rate limit reached'
    const { rerender, container } = render(<RefreshButton control={control({ paused })} />)
    const live = container.querySelector('[aria-live="polite"]')!
    // A button's children are presentational: the region sits beside it, so it is announced.
    expect(live.closest('button')).toBeNull()
    expect(live.parentElement).toBe(screen.getByRole('button').parentElement)
    expect(live).toHaveTextContent('')
    rerender(<RefreshButton control={control({ paused, refused: 1 })} />)
    expect(live).toHaveTextContent(paused)
  })

  it('names the pause from the notice', () => {
    expect(pausedLabel({ kind: 'rate_limited', until: '2026-12-16T07:05:00Z' })).toBe('Refresh paused until 14:05: GitHub rate limit reached')
    expect(pausedLabel(null)).toBeNull()
    expect(pausedLabel({ kind: 'offline', since: '2026-12-16T03:20:00Z' })).toBeNull()
  })
})

describe('AppFooter card size', () => {
  it('offers S, M and L, the current one pressed, each with a tooltip', () => {
    const onCardSize = vi.fn()
    render(<AppFooter {...props({ onCardSize })} />)
    const group = screen.getByRole('group', { name: 'Card size' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['S', 'M', 'L'])
    expect(buttons.map((b) => b.getAttribute('title'))).toEqual(['Small cards', 'Medium cards', 'Large cards'])
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
    fireEvent.click(buttons[2])
    expect(onCardSize).toHaveBeenCalledWith('large')
  })

  it('steps the size with ⌘− and ⌘= (also ⌘+ and the numpad), stopping at the ends', () => {
    const onCardSize = vi.fn()
    const { rerender } = render(<AppFooter {...props({ onCardSize })} />)
    fireEvent.keyDown(document.body, { key: '-', code: 'Minus', metaKey: true })
    expect(onCardSize).toHaveBeenLastCalledWith('small')
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal', metaKey: true })
    expect(onCardSize).toHaveBeenLastCalledWith('large')
    fireEvent.keyDown(document.body, { key: '+', code: 'Equal', metaKey: true, shiftKey: true })
    expect(onCardSize).toHaveBeenLastCalledWith('large')
    fireEvent.keyDown(document.body, { key: '-', code: 'NumpadSubtract', metaKey: true })
    expect(onCardSize).toHaveBeenLastCalledWith('small')
    fireEvent.keyDown(document.body, { key: '+', code: 'NumpadAdd', metaKey: true })
    expect(onCardSize).toHaveBeenLastCalledWith('large')
    onCardSize.mockClear()
    rerender(<AppFooter {...props({ onCardSize, cardSize: 'large' })} />)
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal', metaKey: true })
    expect(onCardSize).not.toHaveBeenCalled()
  })

  it('leaves the size keys alone while typing, and without ⌘', () => {
    const onCardSize = vi.fn()
    render(<><input aria-label="field" /><AppFooter {...props({ onCardSize })} /></>)
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'field' }), { key: '-', code: 'Minus', metaKey: true })
    fireEvent.keyDown(document.body, { key: '-', code: 'Minus' })
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal', ctrlKey: true })
    expect(onCardSize).not.toHaveBeenCalled()
  })

  it('stops the webview from zooming on the size keys', () => {
    render(<AppFooter {...props()} />)
    const notCancelled = fireEvent.keyDown(document.body, { key: '=', code: 'Equal', metaKey: true })
    expect(notCancelled).toBe(false)
  })
})

describe('RefreshButton motion', () => {
  const animate = vi.fn()
  let reduced = false
  beforeEach(() => {
    reduced = false
    animate.mockReset()
    animate.mockImplementation(() => ({ currentTime: 450, cancel: vi.fn(), playState: 'running' }))
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') && reduced, addEventListener() {}, removeEventListener() {} }))
  })
  afterEach(() => { Reflect.deleteProperty(HTMLElement.prototype, 'animate'); vi.unstubAllGlobals() })
  const on = (cls: string) => animate.mock.contexts.map((el, i) => ({ el: el as HTMLElement, keys: animate.mock.calls[i][0] as Keyframe[], opts: animate.mock.calls[i][1] as KeyframeAnimationOptions }))
    .filter((c) => c.el.classList.contains(cls))
  const button = (phase: RefreshControl['phase'], failures = 0) => <RefreshButton control={control({ phase, failures })} />

  it('stays still for a refresh nobody asked for: only a click or ⌘R moves the icon', () => {
    // A timer refresh reaches the footer as a fresh control (still idle) and, here, an offline notice clearing.
    const offline = { kind: 'offline', since: '2026-12-16T03:30:00Z' } as const
    const { rerender } = render(<AppFooter {...props({ notice: offline })} />)
    rerender(<AppFooter {...props({ refresh: control(), notice: null })} />)
    rerender(<AppFooter {...props({ refresh: control() })} />)
    expect(animate).not.toHaveBeenCalled()
    // The spy does see a refresh the user asked for.
    rerender(<AppFooter {...props({ refresh: control({ phase: 'busy' }) })} />)
    expect(animate).toHaveBeenCalled()
  })

  it('spins continuously while busy, 900ms a turn and linear, then eases out to the end of that turn', () => {
    const { rerender } = render(button('idle'))
    rerender(button('busy'))
    const [spin] = on('sync-i')
    expect(spin.keys).toEqual([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }])
    expect(spin.opts).toMatchObject({ duration: 900, iterations: Infinity, easing: 'linear' })
    const cancel = (animate.mock.results[0].value as { cancel: () => void }).cancel
    rerender(button('done'))
    expect(cancel).toHaveBeenCalled()
    const settle = on('sync-i')[1]
    // Half a turn in (450 of 900ms): it finishes from 180°, over --t-med, eased.
    expect(settle.keys).toEqual([{ transform: 'rotate(180deg)' }, { transform: 'rotate(360deg)' }])
    expect(settle.opts).toMatchObject({ duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' })
  })

  it('crossfades the label: the old one up and out 4px, the new one in from 4px below, over --t-med', () => {
    const { rerender, container } = render(button('idle'))
    rerender(button('busy'))
    expect(container.querySelector('.rf-out')).toHaveTextContent('Refresh')
    const out = on('rf-out')[0]
    const into = on('rf-in')[0]
    expect(out.keys).toEqual([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-4px)' }])
    expect(into.keys).toEqual([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }])
    expect(out.opts.duration).toBe(200)
    expect(into.opts.duration).toBe(200)
    expect(container.querySelector('.rf-out')).toHaveAttribute('aria-hidden', 'true')
  })

  it('morphs the icon into a check on success, a crossfade and a scale from .8, over --t-med, and back', () => {
    const { rerender } = render(button('busy'))
    rerender(button('done'))
    const check = on('rf-check')[0]
    expect(check.keys[0]).toMatchObject({ opacity: 0, transform: 'scale(.8)' })
    expect(check.keys[1]).toMatchObject({ opacity: 1, transform: 'scale(1)' })
    expect(check.opts.duration).toBe(200)
    rerender(button('idle'))
    const back = on('sync-h').slice(-1)[0]
    expect(back.keys[0]).toMatchObject({ opacity: 0, transform: 'scale(.8)' })
  })

  it('shakes once on a failure: ±3px, two cycles, over --t-slow', () => {
    const { rerender } = render(button('busy'))
    rerender(button('idle', 1))
    const [shake] = on('ft-refresh')
    expect(shake.keys.map((k) => k.transform)).toEqual(
      ['translateX(0)', 'translateX(3px)', 'translateX(-3px)', 'translateX(3px)', 'translateX(-3px)', 'translateX(0)'],
    )
    expect(shake.opts.duration).toBe(280)
  })

  it('shakes once when a refresh is refused while paused, as for a failure', () => {
    const paused = 'Refresh paused until 14:05: GitHub rate limit reached'
    const { rerender } = render(<RefreshButton control={control({ paused })} />)
    rerender(<RefreshButton control={control({ paused, refused: 1 })} />)
    const [shake] = on('ft-refresh')
    expect(shake.opts.duration).toBe(280)
  })

  it('under reduced motion: no spin, shake, slide or morph; the label swaps at once', () => {
    reduced = true
    const { rerender, container } = render(button('idle'))
    rerender(button('busy'))
    expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeInTheDocument()
    rerender(button('done'))
    rerender(button('idle', 1))
    const paused = 'Refresh paused until 14:05: GitHub rate limit reached'
    rerender(<RefreshButton control={control({ failures: 1, paused })} />)
    rerender(<RefreshButton control={control({ failures: 1, paused, refused: 1 })} />)
    expect(screen.getByText(paused, { selector: '[aria-live]' })).toBeInTheDocument()
    expect(animate).not.toHaveBeenCalled()
    expect(container.querySelector('.rf-out')).toBeNull()
  })
})
