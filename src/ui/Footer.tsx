import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CARD_SIZES, stepSize, type CardSize } from '../rules/cardSize'
import { clockTime } from '../rules/time'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import { isTyping } from './CommandBar'
import { noticeText } from './Header'
import { Icon } from './Icon'
import { canAnimate, EASE, MOTION, reducedMotion } from './motion'
import { SHORTCUTS } from './shortcuts'
import { StableText } from './StableText'
import { Standup, type StandupView } from './Standup'
import type { RefreshPhase } from './useRefresh'

const SIZE_LETTER: Record<CardSize, string> = { small: 'S', medium: 'M', large: 'L' }
const SIZE_NAME: Record<CardSize, string> = { small: 'Small cards', medium: 'Medium cards', large: 'Large cards' }

/** Hints, not buttons: the shortcuts with a short label, from the list the settings menu shows too. */
const HINTS = SHORTCUTS.filter((s) => s.short)

/** ⌘− smaller, ⌘= (or ⌘+) larger, from the main keys or the numpad; 0 for any other key. */
export function sizeStep(e: KeyboardEvent): -1 | 1 | 0 {
  if (!e.metaKey || e.ctrlKey || e.altKey) return 0
  if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-') return -1
  if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '=' || e.key === '+') return 1
  return 0
}

/** The Refresh button's state and action, from useRefresh, shared by the expanded footer and ⌘R. */
export interface RefreshControl {
  phase: RefreshPhase
  /** Bumped by each failed refresh: the button shakes once. */
  failures: number
  /** Bumped by each refresh asked for while paused: the button shakes once and announces the pause. */
  refused: number
  run(): void
  /** While GitHub rate-limits: what the button says instead, and it does nothing. */
  paused: string | null
}

/** Nothing is fetched while GitHub rate-limits, a manual refresh included; the button says until when. */
export function pausedLabel(notice: ReadyNotice | null): string | null {
  return notice?.kind === 'rate_limited' ? `Refresh paused until ${clockTime(notice.until)}: GitHub rate limit reached` : null
}

const LABEL: Record<RefreshPhase, string> = { idle: 'Refresh', busy: 'Refreshing…', done: 'Up to date' }
const LABELS = Object.values(LABEL)
const SLIDE = { duration: MOTION.med, easing: EASE }

/** The refresh line's state: a streak while a fetch runs, the success ink once a refresh lands, else nothing. */
export type RefreshLineState = 'idle' | 'busy' | 'done'

/**
 * Busy while any fetch runs (one asked for, the timer, a show), done for the 2s a refresh the user asked for says
 * "Up to date".
 */
export const refreshLineState = (phase: RefreshPhase, fetching: boolean): RefreshLineState =>
  phase === 'done' ? 'done' : phase === 'busy' || fetching ? 'busy' : 'idle'

/**
 * A 2px line laid over a hairline (the expanded footer's top, the line under the dropdown's header), out of the
 * layout so it moves nothing. Busy, a light streak glides along it, looping; under reduced motion it is a steady
 * accent line instead. Done, it shows the success ink once. Decoration: Refresh and the status say the rest.
 */
export function RefreshLine({ state }: { state: RefreshLineState }) {
  return <span className={`rf-line ${state}`} aria-hidden="true" />
}

/**
 * Refresh, with its label. Busy, the icon takes the accent ink and the label reads "Refreshing…"; landed, a check
 * and "Up to date" in the success ink for 2s; failed, one small shake (the offline notice says why). The icon never
 * turns. The label crossfades with a 4px slide inside a box as wide as its widest label, so nothing beside it
 * moves. Under reduced motion only the colour changes; labels swap at once.
 */
export function RefreshButton({ control }: { control: RefreshControl }) {
  const { phase, failures, refused, run, paused } = control
  const button = useRef<HTMLButtonElement>(null)
  const arc = useRef<HTMLSpanElement>(null)
  const check = useRef<HTMLSpanElement>(null)
  const into = useRef<HTMLSpanElement>(null)
  const out = useRef<HTMLSpanElement>(null)
  const busy = phase === 'busy'
  const done = phase === 'done'

  // The label: the old one leaves up 4px as the new one rises 4px into place.
  const label = LABEL[phase]
  const [leaving, setLeaving] = useState<string | null>(null)
  const shown = useRef(label)
  useLayoutEffect(() => {
    if (shown.current === label) return
    const was = shown.current
    shown.current = label
    if (canAnimate(into.current) && !reducedMotion()) setLeaving(was)
  }, [label])
  useLayoutEffect(() => {
    if (!leaving) return
    out.current?.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-4px)' }], SLIDE)
    into.current?.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], SLIDE)
    const gone = setTimeout(() => setLeaving(null), MOTION.med)
    return () => clearTimeout(gone)
  }, [leaving, label])

  // The icon: the arc becomes a check on success, and back, crossfading in place. Nothing turns or grows.
  const wasDone = useRef(done)
  useLayoutEffect(() => {
    if (wasDone.current === done) return
    wasDone.current = done
    const [enter, leave] = done ? [check.current, arc.current] : [arc.current, check.current]
    if (!canAnimate(enter) || !canAnimate(leave) || reducedMotion()) return
    enter.animate([{ opacity: 0, visibility: 'visible' }, { opacity: 1, visibility: 'visible' }], SLIDE)
    leave.animate([{ opacity: 1, visibility: 'visible' }, { opacity: 0, visibility: 'visible' }], SLIDE)
  }, [done])

  // A failure, or a refresh refused while paused: one small shake, two cycles of ±3px.
  const shakes = failures + refused
  const seenShakes = useRef(shakes)
  useEffect(() => {
    if (seenShakes.current === shakes) return
    seenShakes.current = shakes
    const el = button.current
    if (!canAnimate(el) || reducedMotion()) return
    el.animate(
      ['0', '3px', '-3px', '3px', '-3px', '0'].map((x) => ({ transform: `translateX(${x})` })),
      { duration: MOTION.slow, easing: EASE },
    )
  }, [shakes])

  // A refused refresh is answered in words too, politely, so ⌘R is never silent. Each refusal says it again.
  const [said, setSaid] = useState('')
  const seenRefused = useRef(refused)
  useEffect(() => {
    if (seenRefused.current === refused) return
    seenRefused.current = refused
    // The same words twice would not be read again; a trailing no-break space makes each one new.
    setSaid((was) => (paused === null ? '' : was === paused ? `${paused}\u00a0` : paused))
  }, [refused, paused])

  return (
    <>
      <button
        ref={button} type="button" data-anchor="refresh" className={done ? 'ft-refresh done' : 'ft-refresh'}
        aria-busy={busy || undefined} aria-disabled={paused ? true : undefined} aria-label={paused ?? undefined}
        title={paused ?? 'Refresh (⌘R)'} onClick={() => { if (!busy) run() }}
      >
        <span className="rf-icon" aria-hidden="true">
          <span className="rf-arc" ref={arc}><Icon name="refresh" size={12} /></span>
          <span className="rf-check" ref={check}><Icon name="check" size={12} /></span>
        </span>
        <StableText values={LABELS}>
          <span className="rf-l">
            {leaving && <span className="rf-out" ref={out} aria-hidden="true">{leaving}</span>}
            <span className="rf-in" ref={into} key={label}>{label}</span>
          </span>
        </StableText>
      </button>
      {/* Beside the button, not in it: a button's children are presentational, so a region there is not read. */}
      <span className="vh" aria-live="polite">{said}</span>
    </>
  )
}

export interface AppFooterProps {
  refresh: RefreshControl
  /** Offline, its note shows beside Refresh, unless the header's banner already says it. */
  notice: ReadyNotice | null
  /** The header's banner is showing the notice: offline is said once, there. */
  noticeInBanner?: boolean
  cardSize: CardSize
  onCardSize(size: CardSize): void
  /** The week so far, for Standup beside Refresh. */
  week?: Week
  /** How Standup shows the week, and where its choice is kept. */
  standupView?: StandupView
  onStandupView?(view: StandupView): void
  /** Opens an item's link, from a number in the standup. */
  onOpen?(url: string): void
  /** A fetch is running, asked for or not: the streak along the footer's top line. */
  fetching?: boolean
}

/**
 * The expanded view's one quiet line: Refresh, Standup (and the offline note) on the left; the card size control
 * and the keys worth knowing on the right. ⌘− and ⌘= step the size. Its top line carries the refresh streak.
 */
export function AppFooter({
  refresh, notice, noticeInBanner = false, cardSize, onCardSize, week, fetching = false, standupView = 'prompter',
  onStandupView = () => {}, onOpen = () => {},
}: AppFooterProps) {
  const latest = useRef({ cardSize, onCardSize })
  latest.current = { cardSize, onCardSize }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = sizeStep(e)
      if (dir === 0 || isTyping(e.target)) return
      // The webview would zoom on these otherwise.
      e.preventDefault()
      const next = stepSize(latest.current.cardSize, dir)
      if (next !== latest.current.cardSize) latest.current.onCardSize(next)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const offline = notice?.kind === 'offline' && !noticeInBanner
  return (
    <footer className="app-ft">
      <RefreshLine state={refreshLineState(refresh.phase, fetching)} />
      <RefreshButton control={refresh} />
      {week && <Standup week={week} notice={notice} view={standupView} onView={onStandupView} onOpen={onOpen} />}
      {offline && <span className="ft-note">{noticeText(notice)}</span>}
      <div className="ft-size" data-anchor="size" role="group" aria-label="Card size">
        {CARD_SIZES.map((size) => (
          <button
            key={size} type="button" aria-pressed={size === cardSize} title={SIZE_NAME[size]} aria-label={SIZE_NAME[size]}
            onClick={() => onCardSize(size)}
          >
            <span aria-hidden="true">{SIZE_LETTER[size]}</span>
          </button>
        ))}
      </div>
      <span className="ft-keys" data-anchor="keys">
        {HINTS.map((h) => (
          <span key={h.what}>{h.keys.map((k, i) => <span key={k}>{i > 0 && ' '}<kbd>{k}</kbd></span>)} {h.short}</span>
        ))}
      </span>
    </footer>
  )
}
