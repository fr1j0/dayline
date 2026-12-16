import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Board, Card } from '../../domain/types'
import { shortTitle, writeBrief, type Brief, type CardRef } from '../../rules/brief'
import { Card as CardView } from '../board/Card'
import { Collapse } from '../Collapse'
import { Icon } from '../Icon'
import { useOnShow } from '../useOnShow'

/** A refresh landing this soon after a show still rewrites the brief (the data the show asked for). */
export const SHOW_REFRESH_MS = 5000

/**
 * The brief, written on the first board and again each time the dropdown shows. The first refresh that lands
 * within 5 seconds of a show rewrites it too, unless a reference was opened since that show; after that it stays
 * put until the next show, so it never changes while it is being read. Only today's board writes one: a show
 * while another day is browsed keeps the last brief. `opened` is called when a reference opens.
 */
export function useBrief(board: Board | null, clock: () => Date = () => new Date()): {
  brief: Brief | null; opened: () => void
  /** A refresh the user asked for is on its way: the board it brings rewrites the brief, unless an item is open. */
  manual: () => void
  /** That refresh failed or was held back: no board of its own comes, so a later one must not rewrite the brief. */
  manualMissed: () => void
} {
  const latest = useRef(board)
  latest.current = board
  const now = useRef(clock)
  now.current = clock
  const write = (b: Board | null) => (b && !b.day ? writeBrief(b, now.current()) : null)
  const [brief, setBrief] = useState<Brief | null>(() => write(board))
  // The first board to arrive writes it.
  if (brief === null && board && !board.day) {
    const first = write(board)
    if (first) setBrief(first)
  }
  // When the last show was, while the refresh it may bring can still rewrite the brief.
  const shownAt = useRef<number | null>(null)
  useOnShow(() => {
    const next = write(latest.current)
    if (next) setBrief(next)
    shownAt.current = now.current().getTime()
  })
  const seen = useRef(board)
  const asked = useRef(false)
  useEffect(() => {
    if (seen.current === board) return
    seen.current = board
    if (asked.current) {
      asked.current = false
      shownAt.current = null
      if (briefCardOpen()) return
      const next = write(board)
      if (next) setBrief(next)
      return
    }
    const at = shownAt.current
    if (at === null) return
    shownAt.current = null // only the first refresh after a show
    if (now.current().getTime() - at > SHOW_REFRESH_MS) return
    const next = write(board)
    if (next) setBrief(next)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board])
  const opened = useCallback(() => { shownAt.current = null }, [])
  const manual = useCallback(() => { asked.current = true }, [])
  const manualMissed = useCallback(() => { asked.current = false }, [])
  return { brief, opened, manual, manualMissed }
}

/** Whether the brief has an item open inline; its Esc closes that before anything else. */
export const briefCardOpen = () => document.querySelector('.bf[data-open]') !== null

/** The pull request to offer for an item: its open one first. A pull request is itself, so none. */
function pullOf(card: Card): string | null {
  if (card.item.kind === 'pr') return null
  const pulls = card.item.pulls
  return (pulls.find((p) => p.state === 'open') ?? pulls[0])?.url ?? null
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

/** What can take focus inside the open card, in order. */
const focusables = (box: HTMLElement | null) =>
  [...(box?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? [])]

/**
 * The written brief at the top of "Your day", in Newsreader. Each reference (#number and a short title, in
 * accent ink) opens its item below the brief when activated (click, Enter or Space; never on focus alone), with
 * its actions; the rest of the brief recedes meanwhile. The card sits under the whole paragraph, so the sentences
 * keep flowing as text; focus is carried instead: Tab from the open reference goes into the card, Shift-Tab from
 * its first control back to the reference, and Tab from its last control on to the next reference. Esc closes it
 * and gives focus back to the reference. When the window hides, a focused reference lets go, and a show closes
 * the card, so the brief is never found dimmed. Under it, "Everything else" and when it was written.
 */
export function BriefView({ brief, onOpen, onRest, onOpened }: {
  brief: Brief; onOpen: (url: string) => void
  /** "Everything else": shows the lanes. */
  onRest: () => void
  /** A reference was opened (useBrief's `opened`). */
  onOpened?: () => void
}) {
  const [open, setOpen] = useState<CardRef | null>(null)
  // The card stays while the fold closes.
  const [shown, setShown] = useState<CardRef | null>(null)
  const root = useRef<HTMLElement>(null)
  const cardBox = useRef<HTMLDivElement>(null)
  const popId = useId()

  const refEls = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('.bf-text .bf-ref') ?? [])]
  const refEl = (key: string) => refEls().find((el) => el.dataset.key === key)
  const show = (ref: CardRef) => { setOpen(ref); setShown(ref); onOpened?.() }

  // A new brief starts closed; so does each show.
  useEffect(() => { setOpen(null) }, [brief])
  useOnShow(() => setOpen(null))

  // Hiding the window lets go of a focused reference.
  useEffect(() => {
    const letGo = () => {
      const el = document.activeElement
      if (el instanceof HTMLElement && el.classList.contains('bf-ref') && root.current?.contains(el)) el.blur()
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') letGo() }
    window.addEventListener('blur', letGo)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('blur', letGo)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      setOpen(null)
      refEl(open.key)?.focus()
    }
    // Capture, so it comes before the greeting card's Esc, the browsed day's and closing the dropdown.
    document.addEventListener('keydown', onEsc, true)
    return () => document.removeEventListener('keydown', onEsc, true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Tab from the open reference goes into its card.
  const onRefKey = (e: ReactKeyboardEvent, key: string) => {
    if (e.key !== 'Tab' || e.shiftKey || open?.key !== key) return
    const first = focusables(cardBox.current)[0]
    if (!first) return
    e.preventDefault()
    first.focus()
  }
  // Out of the card: back to its reference, or on to the next one.
  const onCardKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || !open) return
    const items = focusables(cardBox.current)
    if (e.shiftKey && e.target === items[0]) {
      e.preventDefault()
      refEl(open.key)?.focus()
    } else if (!e.shiftKey && e.target === items[items.length - 1]) {
      const refs = refEls()
      const next = refs[refs.findIndex((el) => el.dataset.key === open.key) + 1]
      if (!next) return
      e.preventDefault()
      next.focus()
    }
  }

  const pull = shown ? pullOf(shown.card) : null
  return (
    <section className="bf" aria-label="Brief" data-open={open ? '' : undefined} ref={root}>
      <p className="bf-text">
        {brief.sentences.map((sentence, i) => (
          <span key={i}>
            {i > 0 && ' '}
            {sentence.map((part, j) => {
              if (!('ref' in part)) {
                // No full stop straight after a fragment that ends in an ellipsis.
                const before = sentence[j - 1]
                const cut = before && 'ref' in before && shortTitle(before.ref.card.item.title).endsWith('…')
                return <span key={j}>{cut && part.text.startsWith('.') ? part.text.slice(1) : part.text}</span>
              }
              const { ref } = part
              return (
                <button
                  key={j} type="button" className="bf-ref" aria-expanded={open?.key === ref.key} aria-controls={popId}
                  data-key={ref.key} onClick={() => show(ref)} onKeyDown={(e) => onRefKey(e, ref.key)}
                >
                  #{ref.number}{' '}<span className="bf-frag">{shortTitle(ref.card.item.title)}</span>
                </button>
              )
            })}
          </span>
        ))}
      </p>
      <Collapse open={open !== null} className="bf-pop" id={popId}>
        {shown && (
          <div className="bf-card" ref={cardBox} onKeyDown={onCardKey}>
            <CardView card={shown.card} onOpen={onOpen} size="compact" />
            <div className="bf-acts">
              <button type="button" className="bf-act" onClick={() => onOpen(shown.card.item.url)}>
                <Icon name="mark-github" size={12} />Open on GitHub
              </button>
              {pull && (
                <button type="button" className="bf-act" onClick={() => onOpen(pull)}>
                  <Icon name="git-pull-request" size={12} />Open the pull request
                </button>
              )}
            </div>
          </div>
        )}
      </Collapse>
      <div className="bf-ft">
        {brief.rest > 0 && (
          <button type="button" className="bf-rest" onClick={onRest}>
            Everything else <span className="cc">{brief.rest}</span>
          </button>
        )}
        <span className="bf-at">Written at {timeFormat.format(brief.writtenAt)}</span>
      </div>
    </section>
  )
}
