import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { buildScript, scriptText, type Part, type Ref, type RefKind, type Script, type Topic } from '../rules/recap'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import { inCommandBar, isTyping } from './CommandBar'
import { noticeText } from './Header'
import { Icon, type OcticonName } from './Icon'
import { reducedMotion } from './motion'
import { StableText } from './StableText'
import { DONE_MS } from './useRefresh'

/** The two ways to read the script: all of it with the current topic lit (the default), or one topic at a time. */
export type StandupView = 'prompter' | 'cards'
const VIEWS: [StandupView, string][] = [['prompter', 'Teleprompter'], ['cards', 'Cards']]

const COPY_FAILED = "Couldn't copy the text. Try again."
/** The same words twice would not be read again; a trailing no-break space makes each one new. */
const again = (words: string) => (was: string) => (was === words ? `${words}\u00a0` : words)

/** ⌘⇧S, the shortcut that opens the standup. */
export const isStandupKey = (e: KeyboardEvent) =>
  e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 's'

/** Writes to the clipboard; WebKit without the async clipboard falls back to copying a selection of the text. */
async function writeClipboard(text: string, source: HTMLElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    if (!source) return false
    const range = document.createRange()
    range.selectNodeContents(source)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    const done = document.execCommand?.('copy') ?? false
    selection?.removeAllRanges()
    return done
  }
}

/** Each number's icon and ink: what the item is, as the board shows it. */
const REF_ICON: Record<RefKind, [OcticonName, string]> = {
  bug: ['bug', 'k-bad'], done: ['issue-closed', 'k-ok'], merged: ['git-merge', 'k-mrg'], reverted: ['undo', 'k-fa'],
  open: ['issue-opened', 'k-doing'], review: ['git-pull-request', 'k-mrg'],
}
/** The mark beside a topic's label: the project's colour, or what the topic is about. */
const TOPIC_ICON: Record<Exclude<Topic['kind'], 'project'>, OcticonName> = {
  outside: 'circle', reviews: 'eye', going: 'issue-opened', waiting: 'clock', quiet: 'calendar',
}

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric' })
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long' })
const dateOf = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d) }
/** "Monday 14 – Wednesday 16 December"; a month on each side when the week crosses one; one day alone on Monday. */
export function weekRange(monday: string, today: string): string {
  const from = dateOf(monday)
  const to = dateOf(today)
  if (monday === today) return `${DAY.format(from)} ${MONTH.format(from)}`
  const sameMonth = from.getMonth() === to.getMonth()
  return `${DAY.format(from)}${sameMonth ? '' : ` ${MONTH.format(from)}`} – ${DAY.format(to)} ${MONTH.format(to)}`
}

function TopicMark({ topic }: { topic: Topic }) {
  if (topic.kind === 'project') return <i className={`su-sq c${topic.colorIndex ?? 0}`} aria-hidden="true" />
  return <Icon name={TOPIC_ICON[topic.kind]} size={14} className="su-lm" />
}

function RefChip({ r, onOpen }: { r: Ref; onOpen(url: string): void }) {
  const [icon, ink] = REF_ICON[r.kind]
  return (
    <a
      className="su-ref" href={r.url} title={r.title}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpen(r.url) }}
    >
      <Icon name={icon} size={12} className={ink} />#{r.number}
    </a>
  )
}

function Say({ parts, onOpen }: { parts: Part[]; onOpen(url: string): void }) {
  return (
    <>
      {parts.map((p, i) => ('text' in p
        ? <span key={i}>{p.text}</span>
        : 'strong' in p ? <b key={i}>{p.strong}</b> : <RefChip key={i} r={p.ref} onOpen={onOpen} />))}
    </>
  )
}

/** The counts at the top of the teleprompter, for a glance before reading. */
function Counts({ counts }: { counts: Script['counts'] }) {
  const tiles: [number, string][] = [
    [counts.done, 'done'], [counts.reviewed, 'reviewed'], [counts.going, 'in progress'], [counts.waiting, 'waiting on review'],
  ]
  return (
    <dl className="su-counts">
      {tiles.map(([n, what]) => <div key={what}><dt>{what}</dt><dd>{n}</dd></div>)}
    </dl>
  )
}

/**
 * Standup: the week so far as a script to read out, over the whole expanded window. Teleprompter (the default) shows
 * every topic, the current one lit and the read ones faded; Cards shows one topic at a time with its items. Both keep
 * the same place: ↓, → or Space moves on, ↑ or ← goes back, a click jumps. A number opens its item. Copy puts the
 * script on the clipboard as text. ⌘⇧S opens it; Esc or Close closes it and gives the focus back to the button.
 */
export function Standup({ week, notice, view, onView, onOpen }: {
  week: Week; notice: ReadyNotice | null; view: StandupView; onView(view: StandupView): void; onOpen(url: string): void
}) {
  const [open, setOpen] = useState(false)
  // The moment it opened: the script covers the week up to then.
  const [openedAt, setOpenedAt] = useState(() => new Date())
  const [place, setPlace] = useState(0)
  const [copied, setCopied] = useState(false)
  const [said, setSaid] = useState('')
  const [failed, setFailed] = useState(false)
  const [host, setHost] = useState<HTMLElement | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLPreElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const titleId = useId()
  const { load } = week

  // The script is built once the week has landed and then kept while it stays open, so a refresh never rewrites what
  // the user is reading; each opening builds it afresh.
  const [kept, setKept] = useState<Script | null>(null)
  const built = useMemo(
    () => (open && kept === null && week.data && !week.loading ? buildScript(week.data, openedAt) : null),
    [open, kept, week.data, week.loading, openedAt],
  )
  useEffect(() => { if (built !== null) setKept(built) }, [built])
  const script = kept ?? built
  const topics = script?.topics ?? []
  const last = Math.max(topics.length - 1, 0)

  const show = useCallback(() => {
    // Over the expanded window's frame, its rounded corners included; the page itself when there is no frame.
    setHost(button.current?.closest<HTMLElement>('.dd-x') ?? document.body)
    setOpenedAt(new Date())
    setKept(null)
    setPlace(0)
    setOpen(true)
    setFailed(false)
    load()
  }, [load])
  const close = useCallback(() => {
    setOpen(false)
    button.current?.focus()
  }, [])

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  // ⌘⇧S opens it from anywhere in the expanded view, except while the user types (a field, the command bar).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isStandupKey(e) || isTyping(e.target) || inCommandBar(e.target)) return
      e.preventDefault()
      show()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [show])

  // Open, the sheet takes the focus, so the arrows and Space work at once. Esc closes it wherever the focus is,
  // before anything else hears it (the window's capture phase).
  useEffect(() => {
    if (!open) return
    sheet.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, close])

  // The current topic stays in the middle of the teleprompter, gliding there when motion is welcome.
  useEffect(() => {
    if (!open || view !== 'prompter') return
    const el = sheet.current?.querySelector<HTMLElement>(`[data-topic="${place}"]`)
    el?.scrollIntoView?.({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [open, view, place, script])

  const go = (to: number) => setPlace(Math.min(Math.max(to, 0), last))

  const onKey = (e: ReactKeyboardEvent) => {
    const onControl = e.target instanceof HTMLElement && e.target.closest('button, a') !== null
    if (e.key === 'Tab') {
      // The focus stays inside while it is open: Tab wraps from the last control to the first, and back.
      const all = [...(sheet.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])]
      const first = all[0]
      const end = all[all.length - 1]
      if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first?.focus() }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet.current)) {
        e.preventDefault()
        end?.focus()
      }
      return
    }
    let to: number
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || (e.key === ' ' && !e.shiftKey && !onControl)) to = place + 1
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || (e.key === ' ' && e.shiftKey && !onControl)) to = place - 1
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = last
    else return
    e.preventDefault()
    go(to)
  }

  const copy = async () => {
    if (script === null) return
    const ok = await writeClipboard(scriptText(script), textRef.current)
    setFailed(!ok)
    if (!ok) {
      setSaid(again(COPY_FAILED))
      return
    }
    setCopied(true)
    setSaid(again('Copied'))
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), DONE_MS)
  }

  const current = topics[place]
  const next = topics[place + 1]

  const sheetEl = (
    <div
      className={`su ${view}`} ref={sheet} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
      onKeyDown={onKey}
    >
      <div className="su-in">
        <header className="su-h">
          <div className="su-hl">
            <h2 className="su-t" id={titleId}>Standup</h2>
            {script && <p className="su-range">{weekRange(script.monday, script.today)}</p>}
          </div>
          <div className="su-seg" role="group" aria-label="View">
            {VIEWS.map(([v, label]) => (
              <button key={v} type="button" className={v === view ? 'seg seg-on' : 'seg'} aria-pressed={v === view} onClick={() => onView(v)}>
                {label}
              </button>
            ))}
          </div>
          <button
            type="button" className={copied ? 'ib su-copy done' : 'ib su-copy'} aria-label="Copy as text"
            title="Copy as text" aria-disabled={script === null || undefined} onClick={() => { void copy() }}
          >
            <Icon name={copied ? 'check' : 'copy'} />
          </button>
          <button type="button" className="ib" aria-label="Close" title="Close (Esc)" onClick={close}>
            <Icon name="x" />
          </button>
        </header>
        {notice && (
          <p className="su-note" role="status">
            <Icon name={notice.kind === 'offline' ? 'cloud-offline' : notice.kind === 'rate_limited' ? 'clock' : 'alert'} size={12} />
            <span>{noticeText(notice)}</span>
          </p>
        )}
        {/* One notice at a time: being offline or rate-limited already says why the week may be short. */}
        {week.failed && notice?.kind !== 'rate_limited' && notice?.kind !== 'offline' && (
          <p className="su-note" role="status">
            <Icon name="alert" size={12} />
            <span>Couldn't load all of this week; the script may be short.</span>
          </p>
        )}
        {failed && <p className="su-note bad">{COPY_FAILED}</p>}
        {script === null || current === undefined
          ? (
            <div className="su-bones" role="status" aria-label="Loading your week">
              {['72%', '94%', '80%', '88%', '56%'].map((w) => <i key={w} className="sk-line" style={{ width: w }} aria-hidden="true" />)}
            </div>
          )
          : view === 'prompter'
            ? (
              <>
                <Counts counts={script.counts} />
                <div className="su-script" aria-label="Script">
                  {topics.map((t, i) => (
                    <section
                      key={t.id} data-topic={i} aria-current={i === place ? 'step' : undefined}
                      className={i < place ? 'su-topic read' : i === place ? 'su-topic cur' : 'su-topic'} onClick={() => go(i)}
                    >
                      <h3 className="su-lab"><TopicMark topic={t} />{t.label}</h3>
                      <p className="su-say"><Say parts={t.say} onOpen={onOpen} /></p>
                    </section>
                  ))}
                </div>
              </>
            )
            : (
              <div className="su-card" aria-label="Script">
                <p className="su-step">{place + 1} of {topics.length}</p>
                <h3 className="su-lab"><TopicMark topic={current} />{current.label}</h3>
                <p className="su-say"><Say parts={current.say} onOpen={onOpen} /></p>
                {current.items.length > 0 && (
                  <ul className="su-items">
                    {current.items.map((r) => {
                      const [icon, ink] = REF_ICON[r.kind]
                      return (
                        <li key={r.url}>
                          <a href={r.url} onClick={(e) => { e.preventDefault(); onOpen(r.url) }}>
                            <Icon name={icon} size={14} className={ink} />
                            <span className="su-it">{r.title}</span>
                            <span className="su-n">#{r.number}</span>
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )}
        <footer className="su-f">
          {view === 'cards' && (
            <button type="button" className="bt" aria-disabled={place === 0 || undefined} onClick={() => go(place - 1)}>
              <Icon name="chevron-left" size={12} />Back
            </button>
          )}
          <div className="su-dots" role="group" aria-label="Topics">
            {topics.map((t, i) => (
              <button
                key={t.id} type="button" aria-label={t.label} aria-current={i === place ? 'step' : undefined}
                className={i < place ? 'read' : undefined} onClick={() => go(i)}
              />
            ))}
          </div>
          <span className="su-sp" />
          {view === 'prompter'
            ? <span className="su-hint"><kbd>↑</kbd><kbd>↓</kbd> or <kbd>Space</kbd> to move · a number opens it</span>
            : (
              <>
                {next && <span className="su-hint">Next: <b>{next.label}</b></span>}
                <button type="button" className="bt primary" aria-disabled={!next || undefined} onClick={() => go(place + 1)}>
                  Next<Icon name="chevron-right" size={12} />
                </button>
              </>
            )}
        </footer>
        {/* The text Copy writes, for the clipboard's fallback to select. */}
        {script && <pre className="vh" ref={textRef} aria-hidden="true">{scriptText(script)}</pre>}
      </div>
    </div>
  )

  return (
    <div className="wk">
      <button
        ref={button} type="button" data-anchor="standup" className="ft-refresh ft-week" title="Standup (⌘⇧S)"
        aria-expanded={open} aria-haspopup="dialog" onClick={() => (open ? close() : show())}
      >
        <Icon name="comment-discussion" size={12} />
        <StableText values={['Standup']}>Standup</StableText>
      </button>
      {open && host && createPortal(sheetEl, host)}
      <span className="vh" aria-live="polite">{said}</span>
    </div>
  )
}
