import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { listen } from '@tauri-apps/api/event'
import { afterFontsLoad } from './fonts'
import { EASE, MOTION, reducedMotion } from './motion'
import {
  HELLOS, glyphs, isRightToLeft, isTall, localHello, pickHello, revealTimeline, type Hello, type RevealTimeline,
} from '../rules/greeting'

const CARD_DELAY_MS = 900
const ENGLISH = HELLOS[0]
const systemLanguage = () => (typeof navigator === 'undefined' ? 'en' : navigator.language)

/** The event the Rust side sends each time it shows the dropdown (tray click, ⌘⇧M, reopening the app). */
export const DROPDOWN_SHOWN = 'dropdown-shown'
/** A show's visibilitychange and its event arrive close together; within this, the second is the same show. */
const SAME_SHOW_MS = 1000

/**
 * The hello to show, picked again each time the dropdown shows, never the same twice in a row. The Rust
 * side's dropdown-shown event is the signal; visibilitychange (hidden, then visible) is only a fallback,
 * and a show that sends both picks once. Focus alone changes nothing, so a pinned dropdown keeps its word.
 */
export function useHello(userLanguage: string = systemLanguage()): Hello {
  const [hello, setHello] = useState(() => pickHello(undefined, Math.random, userLanguage))
  useEffect(() => {
    const repick = () => setHello((prev) => pickHello(prev.lang, Math.random, userLanguage))
    let hidden = document.visibilityState === 'hidden'
    // When the last pick came from visibilitychange, so the event for the same show can be skipped.
    let pickedOnVisible = -Infinity
    const onShown = () => {
      hidden = false // this show's visibilitychange, if it comes later, is the same show
      if (performance.now() - pickedOnVisible < SAME_SHOW_MS) { pickedOnVisible = -Infinity; return }
      repick()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hidden = true; return }
      if (!hidden) return
      hidden = false
      pickedOnVisible = performance.now()
      repick()
    }
    let unlisten: (() => void) | null = null
    let gone = false
    listen(DROPDOWN_SHOWN, onShown)
      .then((off) => { if (gone) off(); else unlisten = off })
      .catch(() => {}) // outside Tauri (the preview) visibilitychange alone does it
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      gone = true
      unlisten?.()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [userLanguage])
  return hello
}

/** Whether a greeting's dictionary card is open; its Esc closes the card before anything else. */
export const greetingCardOpen = () => document.querySelector('.greet .dict:not([hidden])') !== null

/** A word in its own language: its lang, its direction, and a taller line for scripts with stacked marks. */
function wordProps(h: Hello) {
  const rtl = isRightToLeft(h.lang)
  return { lang: h.lang, dir: rtl ? 'rtl' as const : undefined, tall: isTall(h.lang) }
}

/**
 * "<hello> <name>": the hello in a random language, in accent ink; the name bold, in primary text.
 * Hovering or focusing the hello turns it, glyph by glyph, into the user's own hello while the name
 * glides to the new width; holding the hover (or ↓ / Enter on focus) opens a dictionary-style card.
 * The accessible name stays "<Language>: hello" throughout, so nothing is re-announced.
 */
export function Greeting(props: GreetingProps) {
  return props.hello ? <Greeted {...props} hello={props.hello} /> : <SelfPicked {...props} />
}

interface GreetingProps {
  /** The picked hello; without one the greeting picks its own. */
  hello?: Hello
  /** The first name; null shows the hello alone. */
  name: string | null
  /** The user's language, for the hello it turns into; the system language by default. */
  userLanguage?: string
}

function SelfPicked(props: GreetingProps) {
  const hello = useHello(props.userLanguage ?? systemLanguage())
  return <Greeted {...props} hello={hello} />
}

function Greeted({ hello, name, userLanguage = systemLanguage() }: GreetingProps & { hello: Hello }) {
  const mine = localHello(userLanguage)
  const target = mine.word === hello.word ? ENGLISH : mine

  const [revealed, setRevealed] = useState(false)
  const [card, setCard] = useState(false)
  const [motion, setMotion] = useState<{ timeline: RevealTimeline; from: Hello } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const box = useRef<HTMLSpanElement>(null)
  const inner = useRef<HTMLSpanElement>(null)
  const lastWidth = useRef<number | null>(null)
  // Hover and focus each hold the turn; it goes back only when neither does.
  const hovered = useRef(false)
  const focused = useRef(false)
  const cardId = useId()

  const shownWord = revealed ? target : hello

  // A new pick while hidden: back to it, with nothing in flight.
  useEffect(() => { setRevealed(false); setMotion(null); setCard(false) }, [hello.lang])
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
    if (settle.current) clearTimeout(settle.current)
  }, [])

  const turn = (to: boolean) => {
    if (to === revealed) return
    const from = to ? hello : target
    const next = to ? target : hello
    lastWidth.current = box.current?.getBoundingClientRect().width ?? null
    const timeline = revealTimeline(glyphs(from.word, from.lang), glyphs(next.word, next.lang), reducedMotion())
    setRevealed(to)
    if (settle.current) clearTimeout(settle.current)
    if (!timeline.animate) { setMotion(null); return }
    setMotion({ timeline, from })
    settle.current = setTimeout(() => setMotion(null), timeline.total)
  }

  // FLIP: the box goes from the old word's width to the new one's, so the name glides instead of jumping.
  useLayoutEffect(() => {
    const el = box.current
    const from = lastWidth.current
    lastWidth.current = null
    if (!el || from === null || !motion || typeof el.animate !== 'function') return
    const to = inner.current?.getBoundingClientRect().width ?? from
    if (Math.abs(to - from) < 0.5) return
    const glide = el.animate([{ width: `${from}px` }, { width: `${to}px` }], {
      duration: motion.timeline.widthMs, easing: EASE,
    })
    // Caveat may still be loading: once it lands the word changes width. Mid-glide, it glides on from where
    // the box is; after the glide, from the width the word had in the fallback font, so it never snaps.
    // Gone by then (the greeting unmounted), there is nothing to move.
    afterFontsLoad(() => {
      if (!el.isConnected) return
      const settled = inner.current?.getBoundingClientRect().width
      if (settled === undefined || Math.abs(settled - to) < 0.5) return
      const start = glide.playState === 'running' ? el.getBoundingClientRect().width : to
      glide.cancel()
      el.animate([{ width: `${start}px` }, { width: `${settled}px` }], { duration: MOTION.fast, easing: EASE })
    })
  }, [revealed, motion])

  const release = () => {
    if (hovered.current || focused.current) return
    setCard(false)
    turn(false)
  }
  const enter = () => {
    hovered.current = true
    turn(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCard(true), CARD_DELAY_MS)
  }
  const leave = () => {
    hovered.current = false
    if (timer.current) clearTimeout(timer.current)
    release()
  }
  const focus = () => { focused.current = true; turn(true) }
  const blur = () => { focused.current = false; release() }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault()
      setCard(true)
    }
  }

  // Esc closes an open card first, wherever focus is: this listens on the document, before the app's
  // window listener, which skips a handled Esc; the day-browsing capture listener checks greetingCardOpen.
  useEffect(() => {
    if (!card) return
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      setCard(false)
    }
    document.addEventListener('keydown', onEsc)
    return () => document.removeEventListener('keydown', onEsc)
  }, [card])

  const word = (h: Hello, list: RevealTimeline['in'] | null, className: string) => {
    const p = wordProps(h)
    return (
      <span
        ref={className === 'hw-in' ? inner : undefined} lang={p.lang} dir={p.dir}
        className={[className, p.tall && 'tall', h.script && 'script'].filter(Boolean).join(' ')}
      >
        {list ? list.map((g, i) => (
          <span key={i} className={className === 'hw-in' ? 'g in' : 'g out'} style={{ animationDelay: `${g.delay}ms` }}>{g.glyph}</span>
        )) : h.word}
      </span>
    )
  }
  const original = wordProps(hello)

  return (
    <span className="greet">
      <dfn
        role="term" className="hello" tabIndex={0} aria-label={`${hello.language}: hello`} aria-describedby={cardId}
        onMouseEnter={enter} onMouseLeave={leave} onFocus={focus} onBlur={blur} onKeyDown={onKey}
      >
        <span className="hw" ref={box} aria-hidden="true">
          {motion && <span className="hw-out-wrap">{word(motion.from, motion.timeline.out, 'hw-out')}</span>}
          {word(shownWord, motion ? motion.timeline.in : null, 'hw-in')}
        </span>
        <span className="dict" id={cardId} role="tooltip" hidden={!card}>
          <span className="dict-h">
            <span className="dict-w" lang={original.lang} dir={original.dir}>{hello.word}</span>
            <span className="dict-l">{hello.language}</span>
          </span>
          <span className="dict-p">
            {hello.romanized && <><span className="dict-r">{hello.romanized}</span><span className="dict-sep" aria-hidden="true"> · </span></>}
            <span className="dict-s">{hello.respelling}</span>
          </span>
          <span className="dict-pos">interjection</span>
        </span>
      </dfn>
      {name && <>{' '}<bdi className="gname">{name}</bdi></>}
    </span>
  )
}
