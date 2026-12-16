import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { helloFor, type Hello } from '../rules/greeting'
import { Greeting, greetingCardOpen, useHello } from './Greeting'

// The Tauri event API: listeners by event name, emitted by hand.
const events = vi.hoisted(() => ({ handlers: new Map<string, Set<() => void>>(), unlistened: 0 }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, handler: () => void) => {
    if (!events.handlers.has(name)) events.handlers.set(name, new Set())
    events.handlers.get(name)!.add(handler)
    return () => { events.handlers.get(name)!.delete(handler); events.unlistened += 1 }
  },
}))
const emit = (name: string) => { for (const h of events.handlers.get(name) ?? []) h() }
import { renderHook } from '@testing-library/react'

const h = (lang: string) => helloFor(lang) as Hello
let reduced = false

beforeEach(() => {
  reduced = false
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') && reduced, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const hello = () => screen.getByRole('term')
const shown = () => hello().querySelector('.hw-in')!

describe('Greeting', () => {
  it('reads "<hello> <name>", the word in its own lang and the name isolated', () => {
    const { container } = render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es-ES" /></h1>)
    // What shows: the hello, one space, the name (the dictionary card is hidden).
    expect(container.querySelector('.hw')!.textContent + container.querySelector('.hello')!.nextSibling!.textContent
      + container.querySelector('bdi')!.textContent).toBe('こんにちは Alex')
    expect(hello()).toHaveAttribute('aria-label', 'Japanese: hello')
    expect(shown()).toHaveAttribute('lang', 'ja')
    expect(container.querySelector('bdi')).toHaveTextContent('Alex')
    expect(hello()).toHaveAttribute('tabindex', '0')
  })

  it('keeps a right-to-left word inside its own span lang, and the name in a bdi', () => {
    const { container } = render(<h1><Greeting hello={h('ar')} name="Alex" userLanguage="en-US" /></h1>)
    const word = container.querySelector('span[lang="ar"]')!
    expect(word).toHaveTextContent('مرحبًا')
    expect(word).toHaveAttribute('dir', 'rtl')
    expect(container.querySelector('bdi')!.textContent).toBe('Alex')
  })

  it('sets Latin and Cyrillic hellos in the script font, and every other script upright', () => {
    for (const [lang, script] of [['es', true], ['ru', true], ['vi', true], ['ja', false], ['ar', false], ['el', false]] as const) {
      const { container, unmount } = render(<h1><Greeting hello={h(lang)} name="Alex" userLanguage="th" /></h1>)
      expect(container.querySelector(`.hw span[lang="${lang}"]`)!.classList.contains('script'), lang).toBe(script)
      // The name stays in the sans.
      expect(container.querySelector('bdi')).not.toHaveClass('script')
      unmount()
    }
  })

  it("sets the user's own Latin hello in the script font when it is revealed", () => {
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es-ES" /></h1>)
    fireEvent.mouseEnter(hello())
    expect(shown()).toHaveAttribute('lang', 'es')
    expect(shown()).toHaveClass('script')
  })

  it('shows the hello alone before the name is known', () => {
    const { container } = render(<h1><Greeting hello={h('es')} name={null} userLanguage="en" /></h1>)
    expect(container.querySelector('.hw')).toHaveTextContent(/^Hola$/)
    expect(container.querySelector('bdi')).toBeNull()
  })

  it("turns into the user's own hello on hover and focus, and back on leave and blur, keeping its name", () => {
    render(<h1><Greeting hello={h('zh-Hans')} name="Alex" userLanguage="es-MX" /></h1>)
    fireEvent.mouseEnter(hello())
    expect(shown()).toHaveTextContent('Hola')
    expect(shown()).toHaveAttribute('lang', 'es')
    expect(hello()).toHaveAttribute('aria-label', 'Mandarin Chinese: hello')
    fireEvent.mouseLeave(hello())
    expect(shown()).toHaveTextContent('你好')
    fireEvent.focus(hello())
    expect(shown()).toHaveTextContent('Hola')
    fireEvent.blur(hello())
    expect(shown()).toHaveTextContent('你好')
  })

  it('shows English when the picked language is already the user’s', () => {
    render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="th-TH" /></h1>)
    fireEvent.mouseEnter(hello())
    expect(shown()).toHaveTextContent('Hello')
  })

  it('dissolves glyph by glyph, each glyph its own grapheme, with staggered delays', () => {
    render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="es" /></h1>)
    fireEvent.mouseEnter(hello())
    const out = [...hello().querySelectorAll<HTMLElement>('.hw-out .g')]
    expect(out.map((g) => g.textContent)).toEqual(['ส', 'วั', 'ส', 'ดี'])
    expect(out.map((g) => g.style.animationDelay)).toEqual(['0ms', '18ms', '36ms', '54ms'])
    const arriving = [...shown().querySelectorAll<HTMLElement>('.g')]
    expect(arriving.map((g) => g.textContent)).toEqual(['H', 'o', 'l', 'a'])
    expect(arriving[0].style.animationDelay).toBe('120ms')
  })

  it('settles back to plain text once the dissolve is over', () => {
    vi.useFakeTimers()
    render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="es" /></h1>)
    fireEvent.mouseEnter(hello())
    act(() => { vi.advanceTimersByTime(600) })
    expect(hello().querySelector('.hw-out')).toBeNull()
    expect(shown().querySelector('.g')).toBeNull()
    expect(shown()).toHaveTextContent('Hola')
  })

  it('swaps at once under reduced motion', () => {
    reduced = true
    render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="es" /></h1>)
    fireEvent.mouseEnter(hello())
    expect(hello().querySelector('.hw-out')).toBeNull()
    expect(shown().querySelector('.g')).toBeNull()
    expect(shown()).toHaveTextContent('Hola')
  })

  it('opens the dictionary card when the hover is held for 900 ms', () => {
    vi.useFakeTimers()
    render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    expect(card).not.toBeVisible()
    fireEvent.mouseEnter(hello())
    act(() => { vi.advanceTimersByTime(800) })
    expect(card).not.toBeVisible()
    act(() => { vi.advanceTimersByTime(100) })
    expect(card).toBeVisible()
    expect(card).toHaveTextContent('สวัสดี')
    expect(card).toHaveTextContent('Thai')
    expect(card).toHaveTextContent('sà-wàt-dii')
    expect(card).toHaveTextContent('sa-wat-DEE')
    expect(card).toHaveTextContent('interjection')
    expect(card.querySelector('[lang="th"]')).toHaveTextContent('สวัสดี')
    fireEvent.mouseLeave(hello())
    expect(card).not.toBeVisible()
  })

  it('leaves the romanization out for a Latin-script word', () => {
    render(<h1><Greeting hello={h('vi')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    expect(card.querySelector('.dict-r')).toBeNull()
    expect(card).toHaveTextContent('sin CHOW')
  })

  it('opens the card from the keyboard with ↓ or Enter, and closes it with Esc, which goes no further', () => {
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    hello().focus()
    fireEvent.keyDown(hello(), { key: 'ArrowDown' })
    expect(card).toBeVisible()
    expect(card).toHaveTextContent('konnichiwa')
    const esc = fireEvent.keyDown(hello(), { key: 'Escape' })
    expect(esc).toBe(false) // default prevented
    expect(card).not.toBeVisible()
    fireEvent.keyDown(hello(), { key: 'Enter' })
    expect(card).toBeVisible()
  })

  it('closes a hover-opened card on Esc before the app sees it, wherever focus is', () => {
    vi.useFakeTimers()
    const seen: boolean[] = []
    const app = (e: KeyboardEvent) => { if (e.key === 'Escape') seen.push(e.defaultPrevented) }
    window.addEventListener('keydown', app)
    try {
      render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es" /></h1>)
      const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
      fireEvent.mouseEnter(hello())
      act(() => { vi.advanceTimersByTime(900) })
      expect(card).toBeVisible()
      expect(greetingCardOpen()).toBe(true)
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(card).not.toBeVisible()
      expect(greetingCardOpen()).toBe(false)
      expect(seen).toEqual([]) // stopped before the app's window listener
      // With the card closed, Esc is the app's again.
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(seen).toEqual([false])
    } finally {
      window.removeEventListener('keydown', app)
    }
  })

  it('stays turned while hover or focus still holds, and turns back only when neither does', () => {
    render(<h1><Greeting hello={h('zh-Hans')} name="Alex" userLanguage="es-MX" /></h1>)
    fireEvent.focus(hello())
    fireEvent.mouseEnter(hello())
    fireEvent.mouseLeave(hello())
    expect(shown()).toHaveTextContent('Hola')
    fireEvent.mouseEnter(hello())
    fireEvent.blur(hello())
    expect(shown()).toHaveTextContent('Hola')
    fireEvent.mouseLeave(hello())
    expect(shown()).toHaveTextContent('你好')
  })

  it('still turns and arms the card where Intl.Segmenter is missing', () => {
    vi.useFakeTimers()
    vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }))
    render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    fireEvent.mouseEnter(hello())
    expect(shown()).toHaveTextContent('Hola')
    act(() => { vi.advanceTimersByTime(900) })
    expect(card).toBeVisible()
  })

  it('picks its own hello once, without a second picker when one is given', () => {
    const random = vi.spyOn(Math, 'random')
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es" /></h1>)
    expect(random).not.toHaveBeenCalled()
    random.mockRestore()
  })
})

const visibility = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useHello', () => {
  beforeEach(() => { events.handlers.clear(); events.unlistened = 0 })

  it('picks a new hello on each dropdown-shown event, never the same twice in a row', async () => {
    const { result } = renderHook(() => useHello('es'))
    await act(async () => {})
    const words = [result.current.lang]
    for (let i = 0; i < 6; i++) {
      act(() => emit('dropdown-shown'))
      words.push(result.current.lang)
    }
    for (let i = 1; i < words.length; i++) expect(words[i]).not.toBe(words[i - 1])
  })

  it('picks once for a show that sends both the event and visibilitychange, in either order', async () => {
    let renders = 0
    const { result } = renderHook(() => { renders += 1; return useHello('es') })
    await act(async () => {})
    const picks = () => renders
    // The event first, then the page turns visible.
    act(() => { visibility('hidden') })
    let before = picks()
    let word = result.current
    act(() => { emit('dropdown-shown'); visibility('visible') })
    expect(picks() - before).toBe(1)
    expect(result.current).not.toBe(word)
    // The page turns visible first, then the event.
    act(() => { visibility('hidden') })
    before = picks()
    word = result.current
    act(() => { visibility('visible'); emit('dropdown-shown') })
    expect(picks() - before).toBe(1)
    expect(result.current).not.toBe(word)
    // A later show picks again.
    before = picks()
    act(() => { emit('dropdown-shown') })
    expect(picks() - before).toBe(1)
  })

  it('stops listening on unmount', async () => {
    const { unmount } = renderHook(() => useHello('es'))
    await act(async () => {})
    unmount()
    await act(async () => {})
    expect(events.handlers.get('dropdown-shown')?.size ?? 0).toBe(0)
  })

  afterEach(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }) })

  it('picks a new hello each time the dropdown shows again, never the same twice', () => {
    const { result } = renderHook(() => useHello('es'))
    const first = result.current
    act(() => { visibility('hidden') })
    expect(result.current).toBe(first)
    act(() => { visibility('visible') })
    expect(result.current.lang).not.toBe(first.lang)
    const second = result.current
    // A re-render alone keeps it.
    act(() => {})
    expect(result.current).toBe(second)
  })

  it('keeps the word while a pinned dropdown only gains and loses focus', () => {
    const { result } = renderHook(() => useHello('es'))
    const first = result.current
    act(() => {
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
      visibility('visible') // shown again without having been hidden
    })
    expect(result.current).toBe(first)
  })
})

describe('Greeting width glide when Caveat lands late', () => {
  const widths = { box: 40, inner: 60 }
  let landFonts: () => void
  let playState: AnimationPlayState
  const animate = vi.fn()

  beforeEach(() => {
    widths.box = 40
    widths.inner = 60
    playState = 'finished'
    animate.mockReset()
    animate.mockImplementation(() => ({ playState, cancel: vi.fn() }))
    let land!: () => void
    const ready = new Promise<void>((resolve) => { land = resolve })
    landFonts = land
    Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loading', ready } })
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.classList.contains('hw') ? widths.box : this.classList.contains('hw-in') ? widths.inner : 0
      return { width, height: 20, top: 0, left: 0, right: width, bottom: 20, x: 0, y: 0, toJSON() {} } as DOMRect
    })
  })
  afterEach(() => {
    Reflect.deleteProperty(document, 'fonts')
    Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    vi.restoreAllMocks()
  })

  const widthsOf = (call: unknown[]) => (call[0] as { width: string }[]).map((k) => k.width)

  it('glides from the fallback width to the landed one when the font arrives after the glide ended', async () => {
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es-ES" /></h1>)
    fireEvent.mouseEnter(hello())
    expect(animate).toHaveBeenCalledTimes(1)
    expect(widthsOf(animate.mock.calls[0])).toEqual(['40px', '60px'])
    // The glide is over and the box already sits at the landed width; until the font came it was 60px.
    widths.box = 70
    widths.inner = 70
    await act(async () => { landFonts() })
    expect(animate).toHaveBeenCalledTimes(2)
    expect(widthsOf(animate.mock.calls[1])).toEqual(['60px', '70px'])
  })

  it('glides on from where the box is while the first glide is still running', async () => {
    playState = 'running'
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es-ES" /></h1>)
    fireEvent.mouseEnter(hello())
    widths.box = 52
    widths.inner = 70
    await act(async () => { landFonts() })
    expect(widthsOf(animate.mock.calls[1])).toEqual(['52px', '70px'])
  })

  it('moves nothing when the greeting is gone by the time the font lands', async () => {
    const { unmount } = render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es-ES" /></h1>)
    fireEvent.mouseEnter(hello())
    unmount()
    widths.inner = 70
    await act(async () => { landFonts() })
    expect(animate).toHaveBeenCalledTimes(1)
  })
})
