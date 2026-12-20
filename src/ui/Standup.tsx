import {
  useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { buildScript, sayText, scriptText, type Part, type Ref, type RefKind, type Script, type Topic } from '../rules/recap'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import { inCommandBar, isTyping } from './CommandBar'
import { noticeText } from './Header'
import { Icon, type OcticonName } from './Icon'
import { reducedMotion } from './motion'
import { StableText } from './StableText'
import { DONE_MS } from './useRefresh'

/** The two ways to read the script: all of it scrolling past a reading line (the default), or one topic at a time. */
export type StandupView = 'prompter' | 'cards'
const VIEWS: [StandupView, string][] = [['prompter', 'Teleprompter'], ['cards', 'Cards']]

/** Playback speeds, slowest first; 1× is a relaxed speaking pace. */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]
const NORMAL = SPEEDS.indexOf(1)
/** At 1×, the teleprompter rises this many pixels a second: about 150 spoken words a minute at its type size. */
export const RISE_PX_PER_S = 12
/** At 1×, a card stays up for its words at this pace, and never less than MIN_CARD_S. */
export const WORDS_PER_MIN = 150
const MIN_CARD_S = 4
/** The reading line, as a share of the teleprompter's height from its top: the lit topic is the one crossing it. */
export const READING_LINE = 0.35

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
/** A project's colour, or the faint ink for work outside the user's projects. */
const colourOf = (c: number | null) => (c === null ? 'var(--fa)' : `var(--p${c})`)

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric' })
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long' })
const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const dateOf = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d) }
/** "Monday 14 – Wednesday 16 December"; a month on each side when the week crosses one; one day alone on Monday. */
export function weekRange(monday: string, today: string): string {
  const from = dateOf(monday)
  const to = dateOf(today)
  if (monday === today) return `${DAY.format(from)} ${MONTH.format(from)}`
  const sameMonth = from.getMonth() === to.getMonth()
  return `${DAY.format(from)}${sameMonth ? '' : ` ${MONTH.format(from)}`} – ${DAY.format(to)} ${MONTH.format(to)}`
}
/** "0:42", "12:05". */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
/** How long a card stays up in auto mode, in seconds, at a speed. */
export const cardSeconds = (t: Topic, speed: number) =>
  Math.max(MIN_CARD_S, (sayText(t).split(/\s+/).length / WORDS_PER_MIN) * 60) / speed

/** A day's heading: its name and date ("Tuesday 15 Dec"); sticky over its day in the teleprompter. */
function DayHead({ topic }: { topic: Topic }) {
  return (
    <h3 className="su-dh">
      {topic.label}
      {topic.date && <span>{SHORT_DATE.format(dateOf(topic.date))}</span>}
      {topic.tally && <span className="su-tally">{topic.tally}</span>}
    </h3>
  )
}

/** A project's colour mark, the small square the board uses. */
const Mark = ({ c }: { c: number | null }) => <i className="su-mk" style={{ background: colourOf(c) }} aria-hidden="true" />

function RefChip({ r, onOpen }: { r: Ref; onOpen(url: string): void }) {
  const [icon, ink] = REF_ICON[r.kind]
  return (
    <a
      className="su-ref" href={r.url} title={r.title}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpen(r.url) }}
    >
      <Mark c={r.colorIndex} /><Icon name={icon} size={12} className={ink} />#{r.number}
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

/** The summary band: the done work as one bar split by project with a legend of counts, then the totals in cells. */
function WeekMix({ script }: { script: Script }) {
  const { counts, projects } = script
  return (
    <div className="su-band su-sum">
      <div className="su-w su-sumi">
      <div className="su-mix">
        {projects.length > 0
          ? (
            <>
              <div className="su-bar" aria-hidden="true">
                {projects.map((p) => <i key={p.id ?? 'outside'} style={{ flex: p.done, background: colourOf(p.colorIndex) }} />)}
              </div>
              <ul className="su-leg" aria-label="Done by project">
                {projects.map((p) => (
                  <li key={p.id ?? 'outside'}><Mark c={p.colorIndex} />{p.label}<b>{p.done}</b></li>
                ))}
              </ul>
            </>
          )
          : <p className="su-leg">Nothing done yet this week</p>}
      </div>
      <dl className="su-tot">
        {([[counts.done, 'done'], [counts.reviewed, 'reviewed'], [counts.going, 'in progress'], [counts.waiting, 'waiting on review']] as const)
          .map(([n, what]) => <div key={what}><dt>{what}</dt><dd>{n}</dd></div>)}
      </dl>
      </div>
    </div>
  )
}

/**
 * Standup: the week so far as a script to read out, day by day, over the whole expanded window. Teleprompter (the
 * default) scrolls every day past a reading line, its heading pinned while it is read, the day on the line lit; Cards
 * shows one day at a time with its items. Play rises the teleprompter slowly, or turns the cards, at a speed the user sets (− and +); Space plays
 * and pauses, to stop for a question. ↓ or → moves on a topic, ↑ or ← goes back, a click jumps. The bar on top shows
 * how far through it is; a clock shows how long the user has been speaking, from the first Play. A number opens its item. Copy puts the script on the
 * clipboard as text. ⌘⇧S opens it; Esc or Close closes it and gives the focus back to the button.
 */
export function Standup({ week, notice, view, onView, onOpen }: {
  week: Week; notice: ReadyNotice | null; view: StandupView; onView(view: StandupView): void; onOpen(url: string): void
}) {
  const [open, setOpen] = useState(false)
  // The moment it opened: the script covers the week up to then.
  const [openedAt, setOpenedAt] = useState(() => new Date())
  // The moment the first Play started it: the clock counts from it, pauses included (a question is still the user's
  // turn). Null until then, so the clock waits at 0:00 while the user waits to speak.
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [place, setPlace] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speedAt, setSpeedAt] = useState(NORMAL)
  const [copied, setCopied] = useState(false)
  const [said, setSaid] = useState('')
  const [failed, setFailed] = useState(false)
  const [host, setHost] = useState<HTMLElement | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const progress = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLPreElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A card's time up so far, in seconds; reset when the card changes.
  const shown = useRef(0)
  const titleId = useId()
  const { load } = week
  const speed = SPEEDS[speedAt]

  // The script is built once the week has landed and then kept while it stays open, so a refresh never rewrites what
  // the user is reading; each opening builds it afresh.
  const [kept, setKept] = useState<Script | null>(null)
  const built = useMemo(
    () => (open && kept === null && week.data && !week.loading ? buildScript(week.data, openedAt) : null),
    [open, kept, week.data, week.loading, openedAt],
  )
  useEffect(() => { if (built !== null) setKept(built) }, [built])
  const script = kept ?? built
  const topics = useMemo(() => script?.topics ?? [], [script])
  const last = Math.max(topics.length - 1, 0)

  const show = useCallback(() => {
    // Over the expanded window's frame, its rounded corners included; the page itself when there is no frame.
    setHost(button.current?.closest<HTMLElement>('.dd-x') ?? document.body)
    setOpenedAt(new Date())
    setNow(Date.now())
    setStartedAt(null)
    setKept(null)
    setPlace(0)
    setPlaying(false)
    setOpen(true)
    setFailed(false)
    load()
  }, [load])
  const close = useCallback(() => {
    setOpen(false)
    setPlaying(false)
    button.current?.focus()
  }, [])

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  // The clock: how long the user has been speaking, from the first Play.
  useEffect(() => {
    if (playing && startedAt === null) {
      setStartedAt(Date.now())
      setNow(Date.now())
    }
  }, [playing, startedAt])
  useEffect(() => {
    if (!open || startedAt === null) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [open, startedAt])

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

  // Open, the sheet takes the focus, so the keys work at once. Esc closes it wherever the focus is, before anything
  // else hears it (the window's capture phase).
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

  /** How far through the current topic the reader is, 0 to 1: the progress bar's current segment fills to it. */
  const fill = (share: number) => progress.current?.style.setProperty('--fill', String(Math.min(Math.max(share, 0), 1)))

  // The teleprompter's lit topic is the one on the reading line, wherever the scroll put it (playing, a key, the
  // wheel); its segment fills as it passes the line.
  const onScroll = useCallback(() => {
    const box = scroller.current
    if (!box) return
    const line = box.getBoundingClientRect().top + box.clientHeight * READING_LINE
    const sections = [...box.querySelectorAll<HTMLElement>('[data-topic]')]
    let at = 0
    sections.forEach((s, i) => { if (s.getBoundingClientRect().top <= line) at = i })
    const r = sections[at]?.getBoundingClientRect()
    if (r) fill((line - r.top) / Math.max(r.height, 1))
    setPlace(at)
  }, [])

  /** Brings a topic to the reading line: the teleprompter scrolls to it; a card shows it, its time starting over. */
  const go = useCallback((to: number) => {
    const target = Math.min(Math.max(to, 0), last)
    if (view === 'cards') {
      shown.current = 0
      fill(0)
      setPlace(target)
      return
    }
    const box = scroller.current
    const section = box?.querySelector<HTMLElement>(`[data-topic="${target}"]`)
    if (!box || !section) { setPlace(target); return }
    const top = section.offsetTop - box.clientHeight * READING_LINE + 1
    if (typeof box.scrollTo === 'function') box.scrollTo({ top, behavior: reducedMotion() ? 'auto' : 'smooth' })
    setPlace(target)
  }, [last, view])

  // Switching views keeps the place: the teleprompter comes back with the same topic on the line.
  useEffect(() => {
    if (!open || !script || view !== 'prompter') return
    const box = scroller.current
    const section = box?.querySelector<HTMLElement>(`[data-topic="${place}"]`)
    if (box && section) box.scrollTop = section.offsetTop - box.clientHeight * READING_LINE + 1
    // Only on a change of view or script: later moves come from go and the scroll itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, view, script])

  // Playing: the teleprompter rises steadily, the cards turn when their time is up; either stops at the end.
  useEffect(() => {
    if (!open || !playing || !script) return
    let frame = 0
    let then = performance.now()
    let rise = scroller.current?.scrollTop ?? 0
    const step = (t: number) => {
      const dt = Math.min((t - then) / 1000, 0.1)
      then = t
      if (view === 'prompter') {
        const box = scroller.current
        if (!box) return
        // The user may have scrolled meanwhile: rise from wherever it is now.
        if (Math.abs(box.scrollTop - rise) > 2) rise = box.scrollTop
        rise += RISE_PX_PER_S * speed * dt
        box.scrollTop = rise
        if (box.scrollTop >= box.scrollHeight - box.clientHeight - 1) { setPlaying(false); return }
      } else {
        shown.current += dt
        const due = cardSeconds(topics[place], speed)
        fill(shown.current / due)
        if (shown.current >= due) {
          if (place >= last) { setPlaying(false); return }
          shown.current = 0
          setPlace(place + 1)
          return
        }
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [open, playing, script, view, speed, place, topics, last])

  const slower = () => setSpeedAt((s) => Math.max(s - 1, 0))
  const faster = () => setSpeedAt((s) => Math.min(s + 1, SPEEDS.length - 1))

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
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === ' ' && !onControl) setPlaying((p) => !p)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(place + 1)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(place - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(last)
    else if (e.key === '-' || e.key === '_') slower()
    else if (e.key === '=' || e.key === '+') faster()
    else return
    e.preventDefault()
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
  const elapsed = startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000))

  const sheetEl = (
    <div
      className={`su ${view}`} ref={sheet} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
      onKeyDown={onKey}
    >
      <header className="su-band su-top">
        {/* The header Settings and Metrics have too: back first, the title with its dates, Esc last. */}
        <div className="su-w su-h">
          <button type="button" className="st-back" aria-label="Back to board" aria-keyshortcuts="Escape" onClick={close}>
            <Icon name="arrow-left" />
          </button>
          <div className="su-hl">
            <h2 className="h1 su-t" id={titleId}>Standup</h2>
            {script && <p className="su-range">{weekRange(script.monday, script.today)}</p>}
          </div>
          <span
            className={startedAt === null ? 'su-live' : 'su-live on'} role="timer" aria-label={`Speaking for ${clock(elapsed)}`}
            title={startedAt === null ? 'Starts with Play' : 'Time since you pressed Play'}
          >
            <i aria-hidden="true" />{clock(elapsed)}
          </span>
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
          <kbd aria-hidden="true">Esc</kbd>
        </div>
      </header>
      {script && <WeekMix script={script} />}
      <div className="su-body">
        <div className="su-w su-main">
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
                <div className="su-script" ref={scroller} aria-label="Script" onScroll={onScroll}>
                  {topics.map((t, i) => (
                    <section
                      key={t.id} data-topic={i} aria-current={i === place ? 'step' : undefined}
                      className={i < place ? 'su-topic read' : i === place ? 'su-topic cur' : 'su-topic'} onClick={() => go(i)}
                    >
                      <DayHead topic={t} />
                      <p className="su-say"><Say parts={t.say} onOpen={onOpen} /></p>
                    </section>
                  ))}
                </div>
              </>
            )
            : (
              <div className="su-card" key={current.id} aria-label="Script">
                <div className="su-card-top">
                  <DayHead topic={current} />
                  <span className="su-count">{place + 1} of {topics.length}</span>
                </div>
                <p className="su-big"><Say parts={current.say} onOpen={onOpen} /></p>
                {current.items.length > 0 && (
                  <ul className="su-items">
                    {current.items.map((r) => {
                      const [icon, ink] = REF_ICON[r.kind]
                      return (
                        <li key={r.url}>
                          <a href={r.url} onClick={(e) => { e.preventDefault(); onOpen(r.url) }}>
                            <Mark c={r.colorIndex} />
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
        </div>
      </div>
      <footer className="su-band su-f">
        <div className="su-w su-prog" ref={progress} aria-hidden="true">
          {topics.map((t, i) => (
            <i key={t.id} className={i < place ? 'done' : i === place ? 'now' : undefined} />
          ))}
        </div>
        <div className="su-w su-fi">
          {view === 'cards' && (
            <button type="button" className="bt" aria-disabled={place === 0 || undefined} onClick={() => go(place - 1)}>
              <Icon name="chevron-left" size={12} />Back
            </button>
          )}
          <button
            type="button" className={playing ? 'su-play on' : 'su-play'} aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-disabled={script === null || undefined}
            onClick={() => { if (script) setPlaying((p) => !p) }}
          >
            <Icon name={playing ? 'pause' : 'play'} />
          </button>
          <div className="su-speed" role="group" aria-label="Speed">
            <button type="button" className="ib" aria-label="Slower" title="Slower (−)" aria-disabled={speedAt === 0 || undefined} onClick={slower}>
              <Icon name="dash" size={12} />
            </button>
            <span className="su-x" aria-live="polite">{speed}×</span>
            <button
              type="button" className="ib" aria-label="Faster" title="Faster (+)"
              aria-disabled={speedAt === SPEEDS.length - 1 || undefined} onClick={faster}
            >
              <Icon name="plus" size={12} />
            </button>
          </div>
          <span className="su-hint"><kbd>Space</kbd> {playing ? 'pause' : 'play'} <kbd>↑</kbd><kbd>↓</kbd> day</span>
          <span className="su-sp" />
          {view === 'cards'
            ? (
              <>
                {next && <span className="su-next">Up next <b>{next.label}</b></span>}
                <button type="button" className="bt primary" aria-disabled={!next || undefined} onClick={() => go(place + 1)}>
                  Next<Icon name="chevron-right" size={12} />
                </button>
              </>
            )
            : <span className="su-count">{topics.length > 0 ? `${place + 1} of ${topics.length}` : ''}</span>}
        </div>
      </footer>
      {/* The text Copy writes, for the clipboard's fallback to select. */}
      {script && <pre className="vh" ref={textRef} aria-hidden="true">{scriptText(script)}</pre>}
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
