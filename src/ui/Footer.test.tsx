import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { AppFooter, type AppFooterProps } from './Footer'

// 10:40 in the test zone (+07:00); updated two minutes before.
const now = new Date('2026-12-16T03:40:00Z')
const props = (over: Partial<AppFooterProps> = {}): AppFooterProps => ({
  lastUpdated: '2026-12-16T03:38:00Z', onRefresh: () => {}, notice: null, cardSize: 'medium', onCardSize: () => {}, now,
  ...over,
})

describe('AppFooter', () => {
  it('is one line: refresh and "Updated …" on the left, the size control and key hints on the right', () => {
    const { container } = render(<AppFooter {...props()} />)
    const footer = container.querySelector('footer.app-ft')!
    expect(footer).toHaveTextContent('Updated 2 min ago')
    expect(screen.getByRole('button', { name: 'Refresh now' })).toBeInTheDocument()
    const hints = [...footer.querySelectorAll('.ft-keys > span')].map((h) => h.textContent)
    expect(hints).toEqual(['⌘K / Filter', 'J K Move', '⌘Q Quit'])
    expect(footer.querySelectorAll('.ft-keys kbd').length).toBeGreaterThanOrEqual(4)
    // Hints, not buttons.
    expect(footer.querySelector('.ft-keys button')).toBeNull()
    const group = screen.getByRole('group', { name: 'Card size' })
    expect(group.compareDocumentPosition(footer.querySelector('.ft-keys')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('refreshes from its button', () => {
    const onRefresh = vi.fn()
    render(<AppFooter {...props({ onRefresh })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('shows the offline note in place of the time', () => {
    const { container } = render(<AppFooter {...props({ notice: { kind: 'offline', since: '2026-12-16T03:20:00Z' } })} />)
    expect(container).toHaveTextContent('Offline, showing data from 10:20')
    expect(container).not.toHaveTextContent('Updated')
  })

  it('keeps the time when the header banner already says offline, so it is said once', () => {
    const { container } = render(<AppFooter {...props({
      notice: { kind: 'offline', since: '2026-12-16T03:20:00Z' }, noticeInBanner: true,
    })} />)
    expect(container).not.toHaveTextContent('Offline')
    expect(container).toHaveTextContent('Updated')
  })

  it('pauses refresh while GitHub rate-limits, and its button says until when', () => {
    const onRefresh = vi.fn()
    render(<AppFooter {...props({ onRefresh, notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } })} />)
    const button = screen.getByRole('button', { name: 'Refresh paused until 14:05: GitHub rate limit reached' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('title', 'Refresh paused until 14:05: GitHub rate limit reached')
    fireEvent.click(button)
    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('says when nothing was loaded yet', () => {
    render(<AppFooter {...props({ lastUpdated: null })} />)
    expect(screen.getByText('Not updated yet')).toBeInTheDocument()
  })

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

describe('AppFooter refresh motion', () => {
  const animate = vi.fn()
  const setup = () => {
    animate.mockReset()
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  }
  const teardown = () => { Reflect.deleteProperty(HTMLElement.prototype, 'animate'); vi.unstubAllGlobals() }
  const turns = () => animate.mock.calls.filter((c) => (c[0] as Keyframe[])[1]?.transform === 'rotate(360deg)').length

  it('turns the sync icon once per refresh, not on first show', () => {
    setup()
    const { rerender } = render(<AppFooter {...props()} />)
    expect(turns()).toBe(0)
    rerender(<AppFooter {...props({ lastUpdated: '2026-12-16T03:39:00Z' })} />)
    expect(turns()).toBe(1)
    expect((animate.mock.lastCall![1] as KeyframeAnimationOptions).duration).toBe(600)
    teardown()
  })

  it('turns at once on a click, and the refresh that click brings does not turn it again', () => {
    setup()
    const { rerender } = render(<AppFooter {...props()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }))
    expect(turns()).toBe(1)
    rerender(<AppFooter {...props({ lastUpdated: '2026-12-16T03:39:00Z' })} />)
    expect(turns()).toBe(1)
    teardown()
  })
})
