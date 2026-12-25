import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import octicons from '@primer/octicons'
import { Icon } from './Icon'
import { AppFooter, pausedLabel, pausedUntil, RefreshButton, type AppFooterProps, type RefreshControl } from './Footer'

const control = (over: Partial<RefreshControl> = {}): RefreshControl => ({ phase: 'idle', failures: 0, refused: 0, run: () => {}, paused: null, ...over })
const props = (over: Partial<AppFooterProps> = {}): AppFooterProps => ({
  refresh: control(), notice: null, cardSize: 'medium', onCardSize: () => {},
  ...over,
})
const withOffer = () => ({
  offer: { version: '0.8.2', current: '0.8.1', notes: [{ kind: 'Fixed' as const, title: 'Faster sync', detail: null }] },
  phase: 'idle' as const, progress: { done: 0, total: null }, last: 'available' as const,
  checkNow: vi.fn(), install: vi.fn(), cancel: vi.fn(), later: vi.fn(),
})
const refreshButton = () => screen.getByRole('button', { name: /^Sync|^Up to date|paused/ })

describe('AppFooter, with an update', () => {
  it('shows the version as now when there is no update', () => {
    const { container } = render(<AppFooter {...props({ updates: { ...withOffer(), offer: null } })} />)
    expect(container.querySelector('.ft-ver')).toHaveTextContent(`v${__APP_VERSION__}`)
    expect(screen.queryByRole('button', { name: /^Update to/ })).toBeNull()
  })

  it('turns the version into Update to 0.8.2, with no tooltip, and opens the panel', () => {
    const { container } = render(<AppFooter {...props({ updates: withOffer() })} />)
    expect(container.querySelector('.ft-ver')).toBeNull()
    const pill = screen.getByRole('button', { name: 'Update to 0.8.2' })
    expect(pill).not.toHaveAttribute('title')
    expect(pill.querySelector('svg')).not.toBeNull()
    fireEvent.click(pill)
    expect(screen.getByRole('heading', { name: 'Dayline 0.8.2' })).toBeInTheDocument()
  })

  it('Esc closes the panel and is marked handled', () => {
    render(<AppFooter {...props({ updates: withOffer() })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Update to 0.8.2' }))
    // fireEvent returns false when the event was marked handled.
    expect(fireEvent.keyDown(screen.getByRole('heading', { name: 'Dayline 0.8.2' }), { key: 'Escape' })).toBe(false)
    expect(screen.queryByRole('heading', { name: 'Dayline 0.8.2' })).toBeNull()
  })
})

describe('AppFooter', () => {
  it('is one line: Refresh on the left, the size control and the version on the right; no update time or key hints', () => {
    const { container } = render(<AppFooter {...props()} />)
    const footer = container.querySelector('footer.app-ft')!
    expect(footer).not.toHaveTextContent('Updated')
    expect(footer).not.toHaveTextContent('Not updated yet')
    expect(screen.getByRole('button', { name: 'Sync' })).toBeInTheDocument()
    // No key caps on the line itself: the keys are behind the ? button.
    expect(footer.querySelector('kbd')).toBeNull()
    const group = screen.getByRole('group', { name: 'Card size' })
    expect(group.compareDocumentPosition(footer.querySelector('.ft-ver')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('ends with the app\'s version, from package.json', () => {
    const { container } = render(<AppFooter {...props()} />)
    const footer = container.querySelector('footer.app-ft')!
    expect(footer.lastElementChild).toHaveClass('ft-ver')
    expect(footer.lastElementChild).toHaveTextContent(`v${__APP_VERSION__}`)
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('shows the offline note beside Refresh when no banner says it', () => {
    const { container } = render(<AppFooter {...props({ notice: { kind: 'offline', since: '2026-12-16T03:20:00Z' } })} />)
    // Short, so it fits whole beside Sync even in the smallest window.
    expect(container.querySelector('.ft-note')).toHaveTextContent(/^Offline · data from 10:20$/)
  })

  it('draws a line along its top edge: a streak while any fetch runs, the success ink once one lands', () => {
    const line = (over: Partial<AppFooterProps>) => {
      const { container, unmount } = render(<AppFooter {...props(over)} />)
      const el = container.querySelector('footer.app-ft > .rf-line')!
      const cls = el.className
      expect(el).toHaveAttribute('aria-hidden', 'true')
      unmount()
      return cls
    }
    expect(line({})).toBe('rf-line idle')
    expect(line({ refresh: control({ phase: 'busy' }) })).toBe('rf-line busy')
    // A fetch nobody asked for (the timer, a show) draws the streak too.
    expect(line({ fetching: true })).toBe('rf-line busy')
    expect(line({ refresh: control({ phase: 'done' }), fetching: false })).toBe('rf-line done')
  })

  it("says a failed board beside Refresh, short, with no tooltip", () => {
    const { container } = render(<AppFooter {...props({ notice: { kind: 'board_failed' } })} />)
    const note = container.querySelector('.ft-note')!
    expect(note).toHaveTextContent(/^Only your work is up to date$/)
    expect(note).not.toHaveAttribute('title')
  })

  it('gives Refresh the bottom-left corner alone: Standup sits on the right, before the card size', () => {
    const week = { items: [], loading: false, failed: false, start: '2026-12-14', load: () => {} } as unknown as AppFooterProps['week']
    const { container } = render(<AppFooter {...props({ week })} />)
    const anchors = [...container.querySelectorAll('footer.app-ft [data-anchor]')].map((e) => e.getAttribute('data-anchor'))
    expect(anchors.slice(0, 3)).toEqual(['refresh', 'standup', 'size'])
    // The right group starts at Standup: it takes the free room before it, so Refresh grows into empty space.
    expect(container.querySelector('footer.app-ft > .wk')!.nextElementSibling).toHaveClass('ft-div')
    expect(container.querySelector('footer.app-ft > .wk')!.nextElementSibling!.nextElementSibling).toHaveClass('ft-size')
  })

  it('divides the right side into places and the app: Standup, a divider, the card size, a divider, ? and the version', () => {
    const week = { items: [], loading: false, failed: false, start: '2026-12-14', load: () => {} } as unknown as AppFooterProps['week']
    const { container } = render(<AppFooter {...props({ week })} />)
    const footer = container.querySelector('footer.app-ft')!
    const wk = footer.querySelector(':scope > .wk')!
    const right = [] as Element[]
    for (let el = wk.nextElementSibling; el; el = el.nextElementSibling) right.push(el)
    const kind = (el: Element) => el.classList.contains('ft-div') ? 'divider' : el.classList.contains('ft-size') ? 'size'
      : el.classList.contains('ft-ver') ? 'version' : el.classList.contains('filter') ? 'help' : el.className
    expect(right.map(kind)).toEqual(['divider', 'size', 'divider', 'help', 'version'])
    for (const d of footer.querySelectorAll('.ft-div')) expect(d).toHaveAttribute('aria-hidden', 'true')
  })

  it('puts Flow after Standup, before the divider, styled like Standup; only when it can open', () => {
    const week = { items: [], loading: false, failed: false, start: '2026-12-14', load: () => {} } as unknown as AppFooterProps['week']
    const onOpenMetrics = vi.fn()
    const { container, unmount } = render(<AppFooter {...props({ week, onOpenMetrics })} />)
    const after = container.querySelector('footer.app-ft > .wk')!.nextElementSibling!
    expect(after).toHaveAccessibleName('Flow')
    expect(after).toHaveAttribute('data-anchor', 'metrics')
    const pulse = render(<Icon name="pulse" size={12} />)
    expect(after.querySelector('.ic')!.outerHTML).toBe(pulse.container.innerHTML)
    pulse.unmount()
    expect(after).toHaveClass('ft-refresh', 'ft-week')
    expect(after.nextElementSibling).toHaveClass('ft-div')
    expect(after).not.toHaveAttribute('title')
    fireEvent.click(after)
    expect(onOpenMetrics).toHaveBeenCalledTimes(1)
    unmount()
    render(<AppFooter {...props({ week })} />)
    expect(screen.queryByRole('button', { name: 'Flow' })).toBeNull()
  })

  it('leaves the rate limit to the Refresh button: no note beside it', () => {
    const { container } = render(<AppFooter {...props({ notice: { kind: 'rate_limited', until: '2026-12-16T07:05:00Z' } })} />)
    expect(container.querySelector('.ft-note')).toBeNull()
  })
})

describe('AppFooter keyboard shortcuts', () => {
  const cap = () => screen.getByRole('button', { name: 'Keyboard shortcuts' })

  it('sits after the card size, before the version, as a question mark that says its key', () => {
    const { container } = render(<AppFooter {...props()} />)
    const group = screen.getByRole('group', { name: 'Card size' })
    expect(group.compareDocumentPosition(cap()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(cap().compareDocumentPosition(container.querySelector('.ft-ver')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(cap().querySelector('svg')).not.toBeNull()
    expect(cap()).toHaveAttribute('aria-keyshortcuts', '?')
    expect(cap()).toHaveAttribute('title', 'Keyboard shortcuts (?)')
  })

  it('lists every key worth knowing, and closes with Esc back on the button', () => {
    render(<AppFooter {...props()} />)
    fireEvent.click(cap())
    expect(cap()).toHaveAttribute('aria-expanded', 'true')
    const keys = screen.getByRole('list', { name: 'Keyboard shortcuts' })
    expect(within(keys).getAllByRole('listitem').map((k) => k.textContent)).toEqual([
      '⌘K /Filter or jump to', 'J KNext or previous card (↑ ↓ too)', '[ ]Previous or next day (← → too)',
      'EExpand or collapse', '⌘1 ⌘2Board or table', '⌘− ⌘=Card size', '⌥1–9Apply a saved view', '⌘RSync',
      '⌘⇧SStandup: your week, to read out', 'EscClose or go back, then hide',
      '⌘QQuit Dayline', '?These shortcuts',
    ])
    fireEvent.keyDown(keys, { key: 'Escape' })
    expect(cap()).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(cap())
  })

  it('opens with ?, but not while typing or with ⌘ held', () => {
    render(<><input aria-label="field" /><AppFooter {...props()} /></>)
    fireEvent.keyDown(screen.getByLabelText('field'), { key: '?', shiftKey: true })
    expect(cap()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.keyDown(document.body, { key: '?', shiftKey: true, metaKey: true })
    expect(cap()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.keyDown(document.body, { key: '?', shiftKey: true })
    expect(cap()).toHaveAttribute('aria-expanded', 'true')
  })

  it('names the keys of its other controls: Sync ⌘R, and ⌘− ⌘= on each size', () => {
    render(<AppFooter {...props()} />)
    expect(screen.getByRole('button', { name: 'Sync' })).toHaveAttribute('aria-keyshortcuts', 'Meta+R')
    const sizes = within(screen.getByRole('group', { name: 'Card size' })).getAllByRole('button')
    for (const b of sizes) {
      expect(b.getAttribute('title')).toMatch(/\(⌘− ⌘= step the size\)$/)
      expect(b).toHaveAttribute('aria-keyshortcuts', 'Meta+Minus Meta+Equal')
    }
  })
})

describe('RefreshButton', () => {
  it('reads Refresh with the one-arc refresh icon, and refreshes on a click', () => {
    const run = vi.fn()
    render(<RefreshButton control={control({ run })} />)
    const button = screen.getByRole('button', { name: 'Sync' })
    expect(button).toHaveAttribute('title', 'Sync (⌘R)')
    const arc = button.querySelector('.rf-arc svg path')
    expect(arc).toHaveAttribute('d', 'M13.25 8a5.25 5.25 0 1 1-1.54-3.71')
    fireEvent.click(button)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('fits its label: no box reserved for a longer one, so no empty room after "Sync"', () => {
    render(<RefreshButton control={control()} />)
    expect(refreshButton().querySelector('.stable, .stable-v')).toBeNull()
    expect(refreshButton().querySelector('.rf-in')).toHaveTextContent(/^Sync$/)
  })

  it('is busy for a fetch nobody asked for too (the timer, a show): "Syncing…", and a click does nothing', () => {
    const run = vi.fn()
    render(<RefreshButton control={control({ run })} fetching />)
    const button = screen.getByRole('button', { name: 'Syncing…' })
    expect(button).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(button)
    expect(run).not.toHaveBeenCalled()
  })

  it('is disabled while any fetch runs, its icon gone: only "Syncing…" shows', () => {
    for (const el of [<RefreshButton key="a" control={control({ phase: 'busy' })} />, <RefreshButton key="b" control={control()} fetching />]) {
      const { unmount } = render(el)
      const button = screen.getByRole('button', { name: 'Syncing…' })
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button.querySelector('.rf-icon')).toBeNull()
      expect(button).toHaveClass('busy')
      unmount()
    }
  })

  it('goes quietly back to Refresh after a fetch nobody asked for: no "Up to date"', () => {
    const { rerender } = render(<RefreshButton control={control()} fetching />)
    rerender(<RefreshButton control={control()} />)
    expect(screen.getByRole('button', { name: 'Sync' })).not.toHaveClass('done')
  })

  it('passes the footer\'s fetching on to Refresh', () => {
    render(<AppFooter {...props({ fetching: true })} />)
    expect(screen.getByRole('button', { name: 'Syncing…' })).toHaveAttribute('aria-busy', 'true')
  })

  it('is busy while the fetch runs: aria-busy, "Syncing…", and a click does nothing more', () => {
    const run = vi.fn()
    render(<RefreshButton control={control({ run, phase: 'busy' })} />)
    const button = screen.getByRole('button', { name: 'Syncing…' })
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
    const paused = 'Sync paused until 14:05: GitHub rate limit reached'
    render(<RefreshButton control={control({ run, paused })} />)
    const button = screen.getByRole('button', { name: paused })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveAttribute('title', paused)
    fireEvent.click(button)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it("reads as GitHub's status while paused: the GitHub mark and \"Rate limited until\", not Refresh", () => {
    const paused = 'Sync paused until 14:05: GitHub rate limit reached'
    render(<RefreshButton control={control({ paused, until: '14:05' })} />)
    const button = screen.getByRole('button', { name: paused })
    expect(button.querySelector('.rf-in')).toHaveTextContent('Rate limited until 14:05')
    const mark = /d="([^"]+)"/.exec(octicons['mark-github'].heights[16]!.path)![1]
    expect(button.querySelector('.rf-arc path')!.getAttribute('d')).toBe(mark)
    expect(button).toHaveClass('paused')
  })

  it('names the time the pause ends', () => {
    expect(pausedUntil({ kind: 'rate_limited', until: '2026-12-16T07:05:00Z' })).toBe('14:05')
    expect(pausedUntil(null)).toBeNull()
    expect(pausedUntil({ kind: 'offline', since: '2026-12-16T03:20:00Z' })).toBeNull()
  })

  it('answers a refused refresh (⌘R or a click while paused) by announcing the pause politely', () => {
    const paused = 'Sync paused until 14:05: GitHub rate limit reached'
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
    expect(pausedLabel({ kind: 'rate_limited', until: '2026-12-16T07:05:00Z' })).toBe('Sync paused until 14:05: GitHub rate limit reached')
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
    expect(buttons.map((b) => b.getAttribute('title'))).toEqual(['Small cards (⌘− ⌘= step the size)', 'Medium cards (⌘− ⌘= step the size)', 'Large cards (⌘− ⌘= step the size)'])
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

  it('never turns or scales the icon: busy, done and back, it only changes colour and crossfades', () => {
    const { rerender } = render(button('idle'))
    rerender(button('busy'))
    rerender(button('done'))
    rerender(button('idle'))
    const icon = animate.mock.contexts.map((el, i) => ({ el: el as HTMLElement, keys: animate.mock.calls[i][0] as Keyframe[] }))
      .filter((c) => c.el.closest('.rf-icon'))
    expect(icon.length).toBeGreaterThan(0)
    for (const { keys } of icon) for (const k of keys) expect(k).not.toHaveProperty('transform')
  })

  it('crossfades the label: the old one up and out 4px, the new one in from 4px below, over --t-med', () => {
    const { rerender, container } = render(button('idle'))
    rerender(button('busy'))
    expect(container.querySelector('.rf-out')).toHaveTextContent('Sync')
    const out = on('rf-out')[0]
    const into = on('rf-in')[0]
    expect(out.keys).toEqual([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-4px)' }])
    expect(into.keys).toEqual([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }])
    expect(out.opts.duration).toBe(200)
    expect(into.opts.duration).toBe(200)
    expect(container.querySelector('.rf-out')).toHaveAttribute('aria-hidden', 'true')
  })

  it('eases its width to the new label over --t-med, from the width it had', () => {
    const widths = new Map<string, number>([['Sync', 60], ['Syncing…', 74], ['Up to date', 88]])
    const spy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('ft-refresh') ? widths.get(this.querySelector('.rf-in')?.textContent ?? '') ?? 0 : 0
    })
    const { rerender } = render(button('idle'))
    rerender(button('busy'))
    const eased = on('ft-refresh').filter((c) => c.keys.some((k) => 'width' in k))
    expect(eased).toHaveLength(1)
    expect(eased[0].keys).toEqual([{ width: '60px' }, { width: '74px' }])
    expect(eased[0].opts.duration).toBe(200)
    // Reduced motion: the width just changes.
    reduced = true
    rerender(button('done'))
    expect(on('ft-refresh').filter((c) => c.keys.some((k) => 'width' in k))).toHaveLength(1)
    spy.mockRestore()
  })

  it('crossfades the icon into a check on success, over --t-med, and back', () => {
    const { rerender } = render(button('busy'))
    rerender(button('done'))
    const check = on('rf-check')[0]
    expect(check.keys[0]).toMatchObject({ opacity: 0 })
    expect(check.keys[1]).toMatchObject({ opacity: 1 })
    expect(check.opts.duration).toBe(200)
    rerender(button('idle'))
    const back = on('rf-arc').slice(-1)[0]
    expect(back.keys[0]).toMatchObject({ opacity: 0 })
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
    const paused = 'Sync paused until 14:05: GitHub rate limit reached'
    const { rerender } = render(<RefreshButton control={control({ paused })} />)
    rerender(<RefreshButton control={control({ paused, refused: 1 })} />)
    const [shake] = on('ft-refresh')
    expect(shake.opts.duration).toBe(280)
  })

  it('under reduced motion: no shake, slide or crossfade; the label swaps at once', () => {
    reduced = true
    const { rerender, container } = render(button('idle'))
    rerender(button('busy'))
    expect(screen.getByRole('button', { name: 'Syncing…' })).toBeInTheDocument()
    rerender(button('done'))
    rerender(button('idle', 1))
    const paused = 'Sync paused until 14:05: GitHub rate limit reached'
    rerender(<RefreshButton control={control({ failures: 1, paused })} />)
    rerender(<RefreshButton control={control({ failures: 1, paused, refused: 1 })} />)
    expect(screen.getByText(paused, { selector: '[aria-live]' })).toBeInTheDocument()
    expect(animate).not.toHaveBeenCalled()
    expect(container.querySelector('.rf-out')).toBeNull()
  })
})
