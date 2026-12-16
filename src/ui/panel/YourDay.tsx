import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import type { Board, Card } from '../../domain/types'
import { pickToday, pillText, type Row, type TodaySignal } from '../../rules/today'
import type { ReadyNotice } from '../../state/viewState'
import { RefreshButton, type RefreshControl } from '../Footer'
import { noticeText } from '../Header'
import { Icon, type OcticonName } from '../Icon'
import { useNow } from '../useNow'
import { useScrollFade } from '../useScrollFade'

/** A signal's tint and ink (the pill's, and the start-here row's), and its Octicon. */
const TONE: Record<TodaySignal['kind'], { tone: 'bad' | 'rv' | 'due'; icon: OcticonName }> = {
  failing: { tone: 'bad', icon: 'x-circle' },
  review: { tone: 'rv', icon: 'eye' },
  late: { tone: 'due', icon: 'clock' },
  due_today: { tone: 'due', icon: 'clock' },
}

/** The item's type: a review (eye), a bug, an open pull request, or an issue. */
function typeIcon(card: Card): { icon: OcticonName; tone: string; label: string } {
  if (card.row === 'reviews') return { icon: 'eye', tone: 'rv', label: 'Review' }
  if (card.isBug) return { icon: 'bug', tone: 'bad', label: 'Bug' }
  if (card.item.kind === 'pr') return { icon: 'git-pull-request', tone: 'ok', label: 'Pull request' }
  return { icon: 'issue-opened', tone: '', label: 'Issue' }
}

/**
 * One row, a small card: type, title on one line, then the number, which hover and keyboard focus swap for the
 * open-in-GitHub arrow in the same slot (both sit in one cell, so nothing moves), then the signal's pill. Click or
 * Enter opens the item on GitHub.
 */
function RowView({ row, top, onOpen }: { row: Row; top: boolean; onOpen(url: string): void }) {
  const { card, signal } = row
  const type = typeIcon(card)
  const tone = signal ? TONE[signal.kind] : null
  const cls = ['yd-row', top && 'top', top && tone && `t-${tone.tone}`].filter(Boolean).join(' ')
  return (
    <li>
      <button
        type="button" className={cls} data-row={card.item.id} data-anchor={top ? 'yd-top' : undefined} title={card.item.title}
        onClick={() => onOpen(card.item.url)}
      >
        <span className={`yd-ti ${type.tone}`} role="img" aria-label={type.label}><Icon name={type.icon} size={14} /></span>
        <span className="yd-t" data-anchor={top ? 'yd-top-t' : undefined}>{card.item.title}</span>
        <span className="yd-n" data-anchor={top ? 'yd-top-n' : undefined}>
          <span className="yd-num">#{card.item.number}</span>
          <span className="yd-go" aria-hidden="true"><Icon name="link-external" size={12} /></span>
        </span>
        {signal && tone && (
          <span className={`yd-pill ${tone.tone}`} data-anchor={top ? 'yd-top-pill' : undefined}><Icon name={tone.icon} size={12} />{pillText(signal)}</span>
        )}
      </button>
    </li>
  )
}

/** Up and Down, or J and K, move between the rows; from none, Down starts at the first and Up at the last. */
function useRowKeys(list: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
      const key = e.key.toLowerCase()
      const forward = e.key === 'ArrowDown' || key === 'j'
      if (!forward && e.key !== 'ArrowUp' && key !== 'k') return
      const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
      if (rows.length === 0) return
      e.preventDefault()
      const at = rows.findIndex((r) => r === document.activeElement)
      const next = at < 0 ? (forward ? 0 : rows.length - 1) : Math.min(Math.max(at + (forward ? 1 : -1), 0), rows.length - 1)
      rows[next].focus({ preventScroll: true })
      rows[next].scrollIntoView?.({ block: 'nearest' })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [list])
}

/**
 * Keeps keyboard focus on its item across a refresh: a row that moves to the other section is a new element, so
 * focus would fall to the page. It goes back to the same item, by its id; if the item is gone, to the row now at
 * the same place, or the last. Focus the user moved elsewhere is left alone.
 */
function useKeepFocus(list: RefObject<HTMLElement | null>, rows: Row[]) {
  const held = useRef<{ id: string; index: number } | null>(null)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const rowsNow = () => [...el.querySelectorAll<HTMLElement>('[data-row]')]
    const onIn = (e: FocusEvent) => {
      const row = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-row]') : null
      held.current = row ? { id: row.dataset.row!, index: rowsNow().indexOf(row) } : null
    }
    // A row removed by a refresh is disconnected by the time it loses focus: that focus is kept.
    const onOut = (e: FocusEvent) => {
      const to = e.relatedTarget
      if (e.target instanceof Node && e.target.isConnected && !(to instanceof Node && el.contains(to))) held.current = null
    }
    el.addEventListener('focusin', onIn)
    el.addEventListener('focusout', onOut)
    return () => {
      el.removeEventListener('focusin', onIn)
      el.removeEventListener('focusout', onOut)
    }
  }, [list])
  useLayoutEffect(() => {
    const el = list.current
    const was = held.current
    if (!el || !was || el.contains(document.activeElement)) return
    const all = [...el.querySelectorAll<HTMLElement>('[data-row]')]
    const target = all.find((r) => r.dataset.row === was.id) ?? all[Math.min(was.index, all.length - 1)]
    if (!target) {
      held.current = null
      return
    }
    target.focus({ preventScroll: true })
    held.current = { id: target.dataset.row!, index: all.indexOf(target) }
  }, [list, rows])
}

interface FooterProps {
  refresh: RefreshControl
  onOpenSettings(): void
  onOpenBoard(): void
  /** False when a refresh cannot help (the token was refused): Refresh is left out. */
  refreshable?: boolean
  /** Open items the rows leave out; their count opens the board. */
  rest?: number
}

/** Refresh and the settings gear on the left; on the right, how many more, which opens the board too. */
function Footer({ refresh, onOpenSettings, onOpenBoard, refreshable = true, rest = 0 }: FooterProps) {
  return (
    <footer className="yd-ft">
      {refreshable && <RefreshButton control={refresh} className="ft-refresh yd-refresh" />}
      <button type="button" className="yd-icon" aria-label="Settings" title="Settings" data-anchor="yd-settings" onClick={onOpenSettings}>
        <Icon name="gear" size={14} />
      </button>
      <span className="yd-sp" />
      {rest > 0 && (
        <button type="button" className="yd-more" data-anchor="yd-more" title="Open the board" onClick={onOpenBoard}>
          {rest} more
        </button>
      )}
    </footer>
  )
}

/** The brand, and the one control: expand to the board, as E does. The collapsed dropdown is never pinned. */
function Brand({ onOpenBoard }: { onOpenBoard(): void }) {
  return (
    <header className="yd-h">
      <span className="yd-brand" data-anchor="yd-brand"><Icon name="issue-tracks" size={14} />Dayline</span>
      <button
        type="button" className="ib yd-expand" data-anchor="yd-expand" aria-label="Open the board (E)"
        title="Open the board (E)" onClick={onOpenBoard}
      >
        <Icon name="screen-full" />
      </button>
    </header>
  )
}

export interface YourDayProps extends FooterProps {
  board: Board
  onOpen(url: string): void
  now?: Date
  /** Offline, rate-limited and the like: one line above the rows. */
  notice?: ReadyNotice | null
  /** A refused token or a missing scope: the notice line offers to sign in again, with a new token. */
  onSignIn?(): void
  /** Signing in again failed (the Keychain refused to sign out first): said under the notice. */
  signInError?: string | null
}

/**
 * The collapsed dropdown: a miniature of the board. "Needs you" (failing checks, reviews, overdue, due today), its
 * first row the place to start, then "Up next" (in progress, then the top of Next), seven rows at most. The header's
 * expand icon and the footer's "N more" open the board; the footer also refreshes and opens settings.
 */
export function YourDay({
  board, onOpen, now: fixedNow, notice = null, onSignIn, signInError = null, ...footer
}: YourDayProps) {
  const now = useNow(fixedNow)
  const { needs, next, rest, needsTotal } = useMemo(() => pickToday(board, now), [board, now])
  const fade = useScrollFade<HTMLDivElement>()
  const list = useRef<HTMLDivElement | null>(null)
  useRowKeys(list)
  const shown = useMemo(() => [...needs, ...next], [needs, next])
  useKeepFocus(list, shown)
  const setList = useCallback((el: HTMLDivElement | null) => { list.current = el; fade(el) }, [fade])
  const empty = needs.length === 0 && next.length === 0
  return (
    <div className="yd">
      <Brand onOpenBoard={footer.onOpenBoard} />
      {notice && (
        <p className="yd-notice" role="status" title={noticeText(notice)}>
          <Icon name={notice.kind === 'offline' ? 'cloud-offline' : 'alert'} size={12} />
          <span className="msg">{noticeText(notice)}</span>
          {(notice.kind === 'auth' || notice.kind === 'scope') && onSignIn && (
            <button type="button" className="yd-notice-act" onClick={onSignIn}>Sign in</button>
          )}
        </p>
      )}
      {signInError && <p className="yd-msg yd-err" role="alert">{signInError}</p>}
      {/* Header and footer stay put; when the screen is too short for it all, only this part scrolls. */}
      <div className="yd-scroll" ref={setList} data-fit-scroll="">
        {needs.length > 0 && (
          <section className="yd-sec" aria-labelledby="yd-needs">
            <h2 id="yd-needs" data-anchor="yd-needs">Needs you <span className="yd-count">{needsTotal}</span></h2>
            <ul className="yd-list">
              {needs.map((row, i) => <RowView key={row.card.key} row={row} top={i === 0} onOpen={onOpen} />)}
            </ul>
          </section>
        )}
        {next.length > 0 && (
          <section className="yd-sec quiet" aria-labelledby="yd-next">
            <h2 id="yd-next" data-anchor="yd-next-h">Up next</h2>
            <ul className="yd-list">
              {next.map((row) => <RowView key={row.card.key} row={row} top={false} onOpen={onOpen} />)}
            </ul>
          </section>
        )}
        {empty && <p className="yd-empty">Nothing open. Enjoy the quiet.</p>}
      </div>
      <Footer {...footer} rest={rest} />
    </div>
  )
}

/** Loading stand-ins for the rows, shaped like them. They say nothing themselves: the status speaks for them. */
export function SkeletonRows() {
  return (
    <div className="yd-scroll sk-rows" role="status" aria-label="Loading your work">
      {[78, 62, 70].map((w, i) => (
        <div key={i} className="sk-row" aria-hidden="true"><i className="sk-ic" /><i className="sk-line" style={{ width: `${w}%` }} /></div>
      ))}
    </div>
  )
}

/** The collapsed dropdown before the board is ready: failed, or (`children` the skeleton rows) loading. */
export function YourDayMessage({ children, action, plain = false, ...footer }: {
  children: ReactNode
  /** `children` is laid out as it is, not as a line of text (the loading skeleton). */
  plain?: boolean
  /** What the user can do about it, under the message. */
  action?: ReactNode
} & FooterProps) {
  return (
    <div className="yd">
      <Brand onOpenBoard={footer.onOpenBoard} />
      {plain ? children : <p className="yd-msg">{children}</p>}
      {action && <div className="yd-act">{action}</div>}
      <Footer {...footer} />
    </div>
  )
}
