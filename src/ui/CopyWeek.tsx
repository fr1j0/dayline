import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent } from 'react'
import { buildRecap } from '../rules/recap'
import type { Week } from '../state/useMyWork'
import type { ReadyNotice } from '../state/viewState'
import { inCommandBar, isTyping } from './CommandBar'
import { noticeText } from './Header'
import { usePopoverPlacement } from './placement'
import { Icon } from './Icon'
import { StableText } from './StableText'
import { DONE_MS } from './useRefresh'
import { useScrollFade } from './useScrollFade'

const COPY_LABELS = ['Copy', 'Copied']
const COPY_FAILED = "Couldn't copy. Select the text and press ⌘C."
/** The same words twice would not be read again; a trailing no-break space makes each one new. */
const again = (words: string) => (was: string) => (was === words ? `${words}\u00a0` : words)

/** ⌘⇧C, the shortcut that opens the recap. */
export const isCopyWeekKey = (e: KeyboardEvent) =>
  e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'c'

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

/**
 * "Copy week": the week so far as a short note for the standup, in a popover over the board (it never pushes
 * anything). The note shows first, selectable, then Copy writes it to the clipboard and says "Copied" for 2s, as
 * Refresh says "Up to date". ⌘⇧C opens it; Esc or Close closes it and gives the focus back to the button.
 */
export function CopyWeek({ week, notice }: { week: Week; notice: ReadyNotice | null }) {
  const [open, setOpen] = useState(false)
  // The moment it opened: the recap covers the week up to then.
  const [openedAt, setOpenedAt] = useState(() => new Date())
  const [copied, setCopied] = useState(false)
  const [said, setSaid] = useState('')
  const [failed, setFailed] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const copyButton = useRef<HTMLButtonElement>(null)
  const textRef = useRef<HTMLPreElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  // Above the button, the footer being the window's foot; below only if the window is too short for it there.
  usePopoverPlacement(pop, open, { gap: 8, prefer: 'above' })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const popId = useId()
  // Past its height the note scrolls, its bar hidden as everywhere; the edge with more fades instead.
  const fade = useScrollFade<HTMLPreElement>()
  const textEl = useCallback((el: HTMLPreElement | null) => {
    textRef.current = el
    return fade(el)
  }, [fade])
  const { load } = week

  // The note is built once the week has landed and then kept while the popover stays open, so a refresh never
  // rewrites what the user is reading or copying; each opening builds it afresh.
  const [kept, setKept] = useState<string | null>(null)
  const built = useMemo(
    () => (open && kept === null && week.data && !week.loading ? buildRecap(week.data, openedAt) : null),
    [open, kept, week.data, week.loading, openedAt],
  )
  useEffect(() => { if (built !== null) setKept(built) }, [built])
  const text = kept ?? built

  const show = useCallback(() => {
    setOpenedAt(new Date())
    setKept(null)
    setOpen(true)
    setFailed(false)
    load()
  }, [load])
  const close = useCallback((refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }, [])

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  // ⌘⇧C opens it from anywhere in the expanded view, except while the user types (a field, the command bar).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isCopyWeekKey(e) || isTyping(e.target) || inCommandBar(e.target)) return
      e.preventDefault()
      show()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [show])

  // Open, the focus goes to Copy; a click outside closes it. Esc closes it wherever the focus is, before anything
  // else hears it (the window's capture phase): the board's day, the dropdown and settings wait for the next Esc.
  useEffect(() => {
    if (!open) return
    copyButton.current?.focus()
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close(true)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, close])

  const copy = async () => {
    if (text === null) return
    const ok = await writeClipboard(text, textRef.current)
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

  // Focus that moves to a real element outside closes it. WebKit does not focus a clicked button, so a click on
  // one of its own buttons blurs to nowhere (null): outside clicks are handled on their own.
  const onBlur = (e: ReactFocusEvent) => {
    const to = e.relatedTarget
    if (open && to instanceof Node && !root.current?.contains(to)) setOpen(false)
  }

  return (
    <div className="wk" ref={root} onBlur={onBlur}>
      <button
        ref={button} type="button" data-anchor="week" className="ft-refresh ft-week" title="Copy week (⌘⇧C)"
        aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? popId : undefined}
        onClick={() => (open ? close(false) : show())}
      >
        <Icon name="copy" size={12} />
        <StableText values={['Copy week']}>Copy week</StableText>
      </button>
      {open && (
        <div className="wk-pop" ref={pop} id={popId} role="dialog" aria-label="Your week so far">
          {notice && (
            <p className="wk-note" role="status">
              <Icon name={notice.kind === 'offline' ? 'cloud-offline' : notice.kind === 'rate_limited' ? 'clock' : 'alert'} size={12} />
              <span>{noticeText(notice)}</span>
            </p>
          )}
          {/* One notice at a time: being offline or rate-limited already says why the week may be short. */}
          {week.failed && notice?.kind !== 'rate_limited' && notice?.kind !== 'offline' && (
            <p className="wk-note" role="status">
              <Icon name="alert" size={12} />
              <span>Couldn't load all of this week; the note may be short.</span>
            </p>
          )}
          {text === null
            ? (
              <div className="wk-text wk-bones" role="status" aria-label="Loading your week">
                {['94%', '80%', '88%', '56%'].map((w) => <i key={w} className="sk-line" style={{ width: w }} aria-hidden="true" />)}
              </div>
            )
            : <pre className="wk-text" ref={textEl} tabIndex={0} aria-label="Recap">{text}</pre>}
          {failed && <p className="wk-note bad">{COPY_FAILED}</p>}
          <div className="wk-acts">
            <button
              ref={copyButton} type="button" className={copied ? 'bt primary done' : 'bt primary'}
              aria-disabled={text === null || undefined} onClick={() => { void copy() }}
            >
              <Icon name={copied ? 'check' : 'copy'} size={12} />
              <StableText values={COPY_LABELS}>{copied ? 'Copied' : 'Copy'}</StableText>
            </button>
            <button type="button" className="bt" onClick={() => close(true)}>Close</button>
          </div>
        </div>
      )}
      <span className="vh" aria-live="polite">{said}</span>
    </div>
  )
}
