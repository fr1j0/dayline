import { useEffect, useRef } from 'react'
import { useSyncTurn } from './useSyncTurn'
import { CARD_SIZES, stepSize, type CardSize } from '../rules/cardSize'
import { clockTime } from '../rules/time'
import type { ReadyNotice } from '../state/viewState'
import { isTyping } from './CommandBar'
import { noticeText, updatedText } from './Header'
import { Icon } from './Icon'
import { SHORTCUTS } from './shortcuts'
import { useNow } from './useNow'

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

export interface AppFooterProps {
  lastUpdated: string | null
  onRefresh(): void
  /** Offline, its note takes the time's place, unless the header's banner already says it. */
  notice: ReadyNotice | null
  /** The header's banner is showing the notice: offline is said once, there, and the footer keeps the time. */
  noticeInBanner?: boolean
  cardSize: CardSize
  onCardSize(size: CardSize): void
  /** A fixed time for tests and the preview; else it ticks. */
  now?: Date
}

/**
 * The expanded view's one quiet line: refresh and when the data was updated (or the offline note) on the
 * left; the card size control and the keys worth knowing on the right. ⌘− and ⌘= step the size.
 */
export function AppFooter({
  lastUpdated, onRefresh, notice, noticeInBanner = false, cardSize, onCardSize, now: fixed,
}: AppFooterProps) {
  const now = useNow(fixed)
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

  const icon = useRef<HTMLSpanElement>(null)
  const turnNow = useSyncTurn(icon, lastUpdated)
  const offline = notice?.kind === 'offline' && !noticeInBanner
  // Nothing is fetched while GitHub rate-limits, a manual refresh included; the button says until when.
  const paused = notice?.kind === 'rate_limited' ? `Refresh paused until ${clockTime(notice.until)}: GitHub rate limit reached` : null
  const label = paused ?? 'Refresh now'
  return (
    <footer className="app-ft">
      <button
        type="button" className="ft-sync" aria-label={label} title={label} aria-disabled={paused ? true : undefined}
        onClick={() => { if (paused) return; turnNow(); onRefresh() }}
      >
        <span className="sync-i" ref={icon}><Icon name="sync" size={12} /></span>
      </button>
      <span className="ft-upd">
        {offline ? noticeText(notice) : lastUpdated ? updatedText(lastUpdated, now) : 'Not updated yet'}
      </span>
      <div className="ft-size" role="group" aria-label="Card size">
        {CARD_SIZES.map((size) => (
          <button
            key={size} type="button" aria-pressed={size === cardSize} title={SIZE_NAME[size]} aria-label={SIZE_NAME[size]}
            onClick={() => onCardSize(size)}
          >
            <span aria-hidden="true">{SIZE_LETTER[size]}</span>
          </button>
        ))}
      </div>
      <span className="ft-keys">
        {HINTS.map((h) => (
          <span key={h.what}>{h.keys.map((k, i) => <span key={k}>{i > 0 && ' '}<kbd>{k}</kbd></span>)} {h.short}</span>
        ))}
      </span>
    </footer>
  )
}
