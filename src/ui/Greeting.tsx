import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useOnShow } from './useOnShow'
import { helloMeaning, isRightToLeft, isTall, pickHello, type Hello } from '../rules/greeting'

const CARD_DELAY_MS = 300
const systemLanguage = () => (typeof navigator === 'undefined' ? 'en' : navigator.language)

export { DROPDOWN_SHOWN } from './useOnShow'

/**
 * The hello to show, picked again each time the dropdown shows (useOnShow), never the same twice in a row.
 * Focus alone changes nothing, so a pinned dropdown keeps its word.
 */
export function useHello(userLanguage: string = systemLanguage()): Hello {
  const [hello, setHello] = useState(() => pickHello(undefined, Math.random, userLanguage))
  useOnShow(() => setHello((prev) => pickHello(prev.lang, Math.random, userLanguage)))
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
 * "<hello> <name>": the hello in a random language, in accent ink; the name bold, in primary text. The word
 * stays put. Holding the hover for 300ms, or focusing it, opens a dictionary-style card over the line: the
 * word, its language, how to say it, and what it means in the user's own language. The accessible name is
 * "<Language>: hello".
 */
export function Greeting(props: GreetingProps) {
  return props.hello ? <Greeted {...props} hello={props.hello} /> : <SelfPicked {...props} />
}

interface GreetingProps {
  /** The picked hello; without one the greeting picks its own. */
  hello?: Hello
  /** The first name; null shows the hello alone. */
  name: string | null
  /** The user's language, for the card's meaning line; the system language by default. */
  userLanguage?: string
}

function SelfPicked(props: GreetingProps) {
  const hello = useHello(props.userLanguage ?? systemLanguage())
  return <Greeted {...props} hello={hello} />
}

function Greeted({ hello, name, userLanguage = systemLanguage() }: GreetingProps & { hello: Hello }) {
  const [card, setCard] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Hover and focus each hold the card open; it closes only when neither does.
  const hovered = useRef(false)
  const focused = useRef(false)
  const cardId = useId()

  // A new pick while hidden: nothing open.
  useEffect(() => { setCard(false) }, [hello.lang])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const release = () => {
    if (hovered.current || focused.current) return
    setCard(false)
  }
  const enter = () => {
    hovered.current = true
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCard(true), CARD_DELAY_MS)
  }
  const leave = () => {
    hovered.current = false
    if (timer.current) clearTimeout(timer.current)
    release()
  }
  const focus = () => { focused.current = true; setCard(true) }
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

  const word = wordProps(hello)

  return (
    <span className="greet">
      <dfn
        role="term" className="hello" tabIndex={0} aria-label={`${hello.language}: hello`} aria-describedby={cardId}
        onMouseEnter={enter} onMouseLeave={leave} onFocus={focus} onBlur={blur} onKeyDown={onKey}
      >
        <span className="hw" aria-hidden="true">
          <span
            lang={word.lang} dir={word.dir}
            className={['hw-w', word.tall && 'tall', hello.script && 'script'].filter(Boolean).join(' ')}
          >
            {hello.word}
          </span>
        </span>
        <span className="dict" id={cardId} role="tooltip" hidden={!card}>
          <span className="dict-h">
            <span className="dict-w" lang={word.lang} dir={word.dir}>{hello.word}</span>
            <span className="dict-l">{hello.language}</span>
          </span>
          <span className="dict-p">
            {hello.romanized && <><span className="dict-r">{hello.romanized}</span><span className="dict-sep" aria-hidden="true"> · </span></>}
            <span className="dict-s">{hello.respelling}</span>
          </span>
          <span className="dict-pos">interjection</span>
          <span className="dict-m">{helloMeaning(hello, userLanguage)}</span>
        </span>
      </dfn>
      {name && <>{' '}<bdi className="gname">{name}</bdi></>}
    </span>
  )
}
