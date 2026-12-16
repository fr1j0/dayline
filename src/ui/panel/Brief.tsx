import { useEffect, useId, useRef, useState } from 'react'
import type { Board, Card } from '../../domain/types'
import { shortTitle, writeBrief, type Brief, type CardRef } from '../../rules/brief'
import { Card as CardView } from '../board/Card'
import { Collapse } from '../Collapse'
import { Icon } from '../Icon'
import { useOnShow } from '../useOnShow'

/**
 * The brief, written on the first board and again each time the dropdown shows; never while it is open, so a
 * refresh landing leaves the text alone. Only today's board writes one: a show while another day is browsed
 * keeps the last brief.
 */
export function useBrief(board: Board | null, clock: () => Date = () => new Date()): Brief | null {
  const latest = useRef(board)
  latest.current = board
  const write = (b: Board | null) => (b && !b.day ? writeBrief(b, clock()) : null)
  const [brief, setBrief] = useState<Brief | null>(() => write(board))
  // The first board to arrive writes it.
  if (brief === null && board && !board.day) {
    const first = write(board)
    if (first) setBrief(first)
  }
  useOnShow(() => {
    const next = write(latest.current)
    if (next) setBrief(next)
  })
  return brief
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

/**
 * The written brief at the top of "Your day", in Newsreader. Each reference (#number and a short title, in
 * accent ink) opens its item inline below, on focus or click, with its actions; the rest of the brief recedes
 * meanwhile. Esc closes it and gives focus back to the reference. Under it, "Everything else" and when it was
 * written.
 */
export function BriefView({ brief, onOpen, onRest }: {
  brief: Brief; onOpen: (url: string) => void
  /** "Everything else": shows the lanes. */
  onRest: () => void
}) {
  const [open, setOpen] = useState<CardRef | null>(null)
  // The card stays while the fold closes.
  const [shown, setShown] = useState<CardRef | null>(null)
  const refs = useRef(new Map<string, HTMLButtonElement>())
  // Focus given back on Esc must not open the card again.
  const quiet = useRef(false)
  const popId = useId()

  const show = (ref: CardRef) => { setOpen(ref); setShown(ref) }

  // A new brief starts closed.
  useEffect(() => { setOpen(null) }, [brief])

  useEffect(() => {
    if (!open) return
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      setOpen(null)
      const el = refs.current.get(open.key)
      if (el) { quiet.current = true; el.focus(); quiet.current = false }
    }
    // Capture, so it comes before the greeting card's Esc, the browsed day's and closing the dropdown.
    document.addEventListener('keydown', onEsc, true)
    return () => document.removeEventListener('keydown', onEsc, true)
  }, [open])

  const pull = shown ? pullOf(shown.card) : null
  return (
    <section className="bf" aria-label="Brief" data-open={open ? '' : undefined}>
      <p className="bf-text">
        {brief.sentences.map((sentence, i) => (
          <span key={i}>
            {i > 0 && ' '}
            {sentence.map((part, j) => {
              if (!('ref' in part)) return <span key={j}>{part.text}</span>
              const { ref } = part
              const expanded = open?.key === ref.key
              return (
                <button
                  key={j} type="button" className="bf-ref" aria-expanded={expanded} aria-controls={popId}
                  ref={(el) => { if (el) refs.current.set(ref.key, el); else refs.current.delete(ref.key) }}
                  onFocus={() => { if (!quiet.current) show(ref) }}
                  onClick={() => show(ref)}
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
          <div className="bf-card">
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
