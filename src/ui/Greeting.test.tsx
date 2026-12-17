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
/** Focus arriving by Tab, as the keyboard brings it. */
const tabTo = (el: HTMLElement) => { fireEvent.keyDown(document, { key: 'Tab' }); act(() => el.focus()) }
const focusBy = (el: HTMLElement) => act(() => el.focus())
const blurOf = (el: HTMLElement) => act(() => el.blur())
const shown = () => hello().querySelector('.hw-w')!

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

  it('shows the hello alone before the name is known', () => {
    const { container } = render(<h1><Greeting hello={h('es')} name={null} userLanguage="en" /></h1>)
    expect(container.querySelector('.hw')).toHaveTextContent(/^Hola$/)
    expect(container.querySelector('bdi')).toBeNull()
  })

  it('never changes the word on hover or focus: the hello stays put', () => {
    vi.useFakeTimers()
    render(<h1><Greeting hello={h('zu')} name="Alex" userLanguage="es-MX" /></h1>)
    const before = hello().querySelector('.hw')!.innerHTML
    fireEvent.mouseEnter(hello())
    act(() => { vi.advanceTimersByTime(1000) })
    expect(hello().querySelector('.hw')!.innerHTML).toBe(before)
    fireEvent.focus(hello())
    expect(shown()).toHaveTextContent('Sawubona')
    expect(shown()).toHaveAttribute('lang', 'zu')
    expect(hello()).toHaveAttribute('aria-label', 'Zulu: hello')
  })

  it('has nothing left of the old reveal: no dissolving glyphs, no second word, no width glide', () => {
    const animate = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: animate })
    try {
      const { container } = render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="es" /></h1>)
      fireEvent.mouseEnter(hello())
      fireEvent.focus(hello())
      expect(container.querySelector('.g, .hw-out, .hw-out-wrap, .hw-in')).toBeNull()
      expect(container.querySelectorAll('.hw [lang]')).toHaveLength(1)
      expect(animate).not.toHaveBeenCalled()
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    }
  })

  it('opens the dictionary card when the hover is held for 300 ms', () => {
    vi.useFakeTimers()
    render(<h1><Greeting hello={h('th')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    expect(card).not.toBeVisible()
    fireEvent.mouseEnter(hello())
    act(() => { vi.advanceTimersByTime(299) })
    expect(card).not.toBeVisible()
    act(() => { vi.advanceTimersByTime(1) })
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

  it("states the meaning: the language and the word's sense, in the user's own language", () => {
    const meaning = (lang: string, user: string) => {
      const { unmount } = render(<h1><Greeting hello={h(lang)} name="Alex" userLanguage={user} /></h1>)
      const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
      const text = card.querySelector('.dict-m')?.textContent
      unmount()
      return text
    }
    expect(meaning('zu', 'en-US')).toBe('Zulu, hello')
    expect(meaning('zu', 'es-ES')).toBe('Zulú, hola')
    expect(meaning('ja', 'de')).toBe('Japanisch, hallo')
    // The user's own language picked: the sense is still given, in their words.
    expect(meaning('es', 'es-MX')).toBe('Español, hola')
  })

  it('opens the card on keyboard focus (Tab), and closes it on blur', () => {
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    tabTo(hello())
    expect(card).toBeVisible()
    blurOf(hello())
    expect(card).not.toBeVisible()
  })

  it('never opens the card without the user: not on programmatic focus, a click, or the window coming back', () => {
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    // Focus moved by script.
    focusBy(hello())
    expect(card).not.toBeVisible()
    blurOf(hello())
    // A click focuses it too, even right after a Tab elsewhere: the hover is what opens the card then.
    fireEvent.keyDown(document, { key: 'Tab' })
    fireEvent.pointerDown(hello())
    focusBy(hello())
    expect(card).not.toBeVisible()
    blurOf(hello())
    // Tabbed to, then the window hides and comes back: the restored focus opens nothing.
    tabTo(hello())
    expect(card).toBeVisible()
    act(() => { window.dispatchEvent(new Event('blur')) })
    expect(card).not.toBeVisible()
    expect(hello()).not.toHaveFocus()
    focusBy(hello()) // what the webview's activation restores
    expect(card).not.toBeVisible()
  })

  it('lets go of focus when the dropdown hides', () => {
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es" /></h1>)
    tabTo(hello())
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(hello()).not.toHaveFocus()
    } finally {
      Reflect.deleteProperty(document, 'visibilityState')
    }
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
      act(() => { vi.advanceTimersByTime(300) })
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

  it('keeps the card open while hover or focus still holds, and closes it only when neither does', () => {
    vi.useFakeTimers()
    render(<h1><Greeting hello={h('ja')} name="Alex" userLanguage="es" /></h1>)
    const card = document.getElementById(hello().getAttribute('aria-describedby')!)!
    tabTo(hello())
    fireEvent.mouseEnter(hello())
    fireEvent.mouseLeave(hello())
    expect(card).toBeVisible()
    fireEvent.mouseEnter(hello())
    act(() => { vi.advanceTimersByTime(300) })
    fireEvent.blur(hello())
    expect(card).toBeVisible()
    fireEvent.mouseLeave(hello())
    expect(card).not.toBeVisible()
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
