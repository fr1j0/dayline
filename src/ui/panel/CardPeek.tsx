import { use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Card, ProjectMeta, PullSignal, Signal, WorkItem } from '../../domain/types'
import { updatedAgo } from '../../rules/time'
import { People } from '../board/Card'
import { PullIcon } from '../PullIcon'
import { canAsk } from '../../rules/askForReview'
import { AskForReview } from '../board/AskForReview'
import { Viewer } from '../viewer'
import { Icon, type OcticonName } from '../Icon'
import { statusTone } from '../../rules/statusTone'
import { useDescription } from '../useDescription'

/** What the preview shows of one card: the board's card when it has one, else the bare item (Done's finished work). */
export interface PeekSource { item: WorkItem; card: Card | null }

const SIGNAL_ICON: Record<Signal['kind'], OcticonName> = {
  checks_failing: 'x-circle', overdue: 'clock', due_soon: 'calendar', awaiting_approval: 'eye', merged: 'git-merge',
  approved: 'check-circle', from: 'eye', subissues: 'issue-tracks', size: 'issue-tracks', reopened: 'issue-opened',
  changes_requested: 'file-diff',
}
const PILL: Record<Signal['tone'], string> = { bad: 'bad', warn: 'due', review: 'rv', ok: 'ok', merged: 'mrg', muted: '' }

/** A pull request's state in words, with its tone and a rank: worst first. */
export function pullState(p: PullSignal): { text: string; tone: string; rank: number } {
  if (p.state === 'merged') return { text: 'Merged', tone: 'mrg', rank: 6 }
  if (p.state === 'closed') return { text: 'Not merged', tone: '', rank: 7 }
  if (p.checks === 'fail') return { text: 'Checks failing', tone: 'bad', rank: 0 }
  if (p.reviewDecision === 'changes_requested') return { text: 'Changes requested', tone: 'bad', rank: 1 }
  if (p.isDraft) return { text: 'Draft', tone: '', rank: 4 }
  if (p.checks === 'pending') return { text: 'Checks running', tone: '', rank: 3 }
  if (p.reviewDecision === 'approved') return { text: 'Approved', tone: 'ok', rank: 5 }
  return { text: 'Needs review', tone: 'rv', rank: 2 }
}

const dateText = (ymd: string) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

const CLOSED: Record<string, string> = { completed: 'Completed', not_planned: 'Closed as not planned', duplicate: 'Closed as a duplicate' }

/** A boxed section with a small heading. */
function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="ydp-box">
      <h3 className="ydp-bh"><span>{title}</span>{aside != null && <span className="ydp-ba">{aside}</span>}</h3>
      {children}
    </section>
  )
}

/**
 * A card's preview, opened by a click: it floats by the card, over the columns, so nothing moves. It answers "what do I
 * do next?" for that card. A header strip says what it is and where it lives: "Issue #264 · acme/ui" on the left, its
 * project's mark and name on the right; then the whole title with the cards' own pill and the labels; then boxed sections, the one that matters for its signal first:
 * its plan as small icon chips (status, due date, priority, size, each only when it adds something); then boxed
 * sections, the one that matters for its signal first: its pull requests (failing), the review's state, the
 * sub-issues left (a parent). A footer holds the people, when it last changed, and two quiet icons in the corner: Open on GitHub
 * (the one way out of the app) and Copy link. Nothing here is fetched: it is what the board already holds.
 */
export function CardPeek({ source, projects, now, cardTop, cardBottom, left, onOpen, onClose, loadDescription }: {
  source: PeekSource; projects: readonly ProjectMeta[]; now: Date
  /** Fetches the item's description when the preview opens; without it, no description shows. */
  loadDescription?(id: string): Promise<string | null>
  /** The card's edges in the dropdown: the preview sits under it, else over it, else as low as the dropdown allows. */
  cardTop: number; cardBottom: number; left: number
  onOpen(url: string): void; onClose(): void
}) {
  const { item, card } = source
  const values = item.projectValues[0] ?? null
  const project = card?.project ?? projects.find((p) => p.id === values?.projectId) ?? null
  const bug = card?.isBug || item.issueType === 'Bug'
  const type: { icon: OcticonName; tone: string; label: string } = item.kind === 'pr'
    ? { icon: item.state === 'merged' ? 'git-merge' : 'git-pull-request', tone: item.state === 'open' ? 'ok' : 'mrg', label: 'Pull request' }
    : bug ? { icon: 'bug', tone: 'bad', label: 'Bug' }
      : { icon: item.state === 'open' ? 'issue-opened' : 'issue-closed', tone: item.state === 'open' ? 'ok' : 'mrg', label: 'Issue' }
  const parent = card?.parent && card.parent.total > 0 ? card.parent : null
  const signal = card?.signal ?? null
  const failing = signal?.kind === 'checks_failing' ? item.pulls.find((p) => p.checks === 'fail') ?? null : null
  const ago = updatedAgo(item.updatedAt, now).replace(/^Updated /, '')
  // The description, asked for when the preview opens: a shimmer while it comes, nothing when it is empty or fails.
  const loaded = useDescription(item.id, loadDescription)
  const description = loaded.state === 'loaded' ? loaded.text : null

  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    void navigator.clipboard?.writeText(item.url).then(() => {
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1200)
    }, () => {})
  }
  // Measured once laid out: under the card when it fits, else over it, else pinned inside the dropdown.
  const box = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(cardBottom - 8)
  useLayoutEffect(() => {
    const el = box.current
    const room = el?.offsetParent?.clientHeight ?? 0
    if (!el || !room) return
    const h = el.offsetHeight
    if (cardBottom - 8 + h <= room - 8) setTop(cardBottom - 8)
    else if (cardTop + 8 - h >= 8) setTop(cardTop + 8 - h)
    else setTop(Math.max(8, room - 8 - h))
  }, [cardTop, cardBottom, item.id, loaded])
  // Focus goes to the popover itself, so keys (Esc, Tab to its buttons) work in it, and a click draws no focus ring on
  // its first button: WebKit rings a button focused by script, even after a mouse click.
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [item.id])

  const viewer = use(Viewer)
  // The sections, each only when it has something to say.
  const sections: { key: string; node: ReactNode }[] = []
  const pulls = item.kind === 'pr' ? [] : [...item.pulls].sort((a, b) => pullState(a).rank - pullState(b).rank)
  if (pulls.length > 0) {
    sections.push({
      key: 'pulls',
      node: (
        <Section title={pulls.length === 1 ? 'Pull request' : 'Pull requests'} aside={pulls.length > 1 ? pulls.length : undefined}>
          <ul className="ydp-list">
            {pulls.map((p) => {
              const st = pullState(p)
              return (
                <li key={p.number} className={`pr-${p.state}${st.tone === 'bad' ? ' bad' : ''}`}>
                  <PullIcon state={p.state} />
                  <button type="button" className="ydp-link" aria-label={`Open #${p.number} on GitHub`} onClick={() => onOpen(p.url)}>#{p.number}</button>
                  {canAsk(p, viewer) && <AskForReview pull={p} />}
                  <span className={`ydp-st ${st.tone}`}>{st.text}</span>
                </li>
              )
            })}
          </ul>
        </Section>
      ),
    })
  }
  const own = item.kind === 'pr' ? item.pulls.find((p) => canAsk(p, viewer)) : undefined
  const asker = card?.requestedBy ?? item.people[0]?.login ?? null
  const self = item.kind === 'pr' && item.pulls[0] ? pullState(item.pulls[0]) : null
  // The pill already says who asked ("From sam-lee"): the box only when it adds the pull request's state.
  if (card?.row === 'reviews' && item.kind === 'pr' && (self || (asker && signal?.kind !== 'from'))) {
    sections.push({
      key: 'review',
      node: (
        <Section title="Review">
          <ul className="ydp-list">
            {asker && signal?.kind !== 'from' && <li className="who"><Icon name="person-fill" size={12} /><span>Asked by {asker}</span></li>}
            {self && <li className={`pr-open${self.tone === 'bad' ? ' bad' : ''}`}><Icon name="git-pull-request" size={12} /><span className={`ydp-st ${self.tone}`}>{self.text}</span></li>}
          </ul>
        </Section>
      ),
    })
  }
  // The plan as small icon chips under the title, each only when it says something the card and pill do not.
  const LANE_NAME: Record<string, string> = { next: 'next', progress: 'in progress', done: 'done' }
  const facts: { key: string; icon: OcticonName | null; text: string; tone: string; bars?: number; badge?: string }[] = []
  const statusText = values?.status?.option ?? null
  if (statusText && (!card || statusText.toLowerCase() !== LANE_NAME[card.lane])) {
    facts.push({ key: 'status', icon: 'dot-fill', text: statusText, tone: card ? `tone-${statusTone(statusText, card.statusLane ?? card.lane)}` : '' })
  }
  const dueAlready = signal?.kind === 'overdue' || signal?.kind === 'due_soon'
  if (values?.targetDate && !dueAlready && item.state === 'open') {
    const days = Math.round((Date.parse(`${values.targetDate}T12:00:00`) - now.getTime()) / 86_400_000)
    facts.push({
      key: 'due', icon: 'calendar', text: `Due ${dateText(values.targetDate)}`, tone: days < 0 ? 'bad' : days <= 1 ? 'due' : '',
    })
  }
  if (values?.priority) {
    const p = values.priority.toLowerCase()
    // Only a high priority is worth a word here.
    if (/urgent|high|p0|p1|critical/.test(p)) facts.push({ key: 'priority', icon: null, text: `${values.priority} priority`, tone: 'bad', bars: 3 })
  }
  if (parent) {
    // Open sub-issues: a failing one first (its checks are why the parent is flagged), then in progress, then next.
    const rank = (c: typeof parent.children[number]) => (c.checksFailing ? 0 : c.lane === 'progress' ? 1 : 2)
    const open = parent.children.filter((c) => c.lane !== 'done').sort((a, b) => rank(a) - rank(b))
    const leftCount = parent.total - parent.done
    sections.push({
      key: 'subs',
      node: (
        <Section title="Sub-issues" aside={`${parent.done} of ${parent.total} done`}>
          <span className="ydp-bar" aria-hidden="true"><i style={{ width: `${(100 * parent.done) / parent.total}%` }} /></span>
          {open.length > 0 && (
            <ul className="ydp-list">
              {open.slice(0, 4).map((c) => (
                <li key={c.item.id} className={c.checksFailing ? 'bad' : `lane-${c.lane}`}>
                  <Icon name={c.checksFailing ? 'x-circle' : c.lane === 'progress' ? 'dot-fill' : 'circle'} size={12} />
                  <span className="ydp-ell">{c.item.title}</span>
                  {c.checksFailing && <span className="ydp-st bad">Checks failing</span>}
                </li>
              ))}
              {leftCount > 4 && <li className="ydp-more">and {leftCount - 4} more left</li>}
            </ul>
          )}
        </Section>
      ),
    })
  }
  // The section that answers this card's signal goes first.
  const lead = signal?.kind === 'checks_failing' ? (pulls.length > 0 ? 'pulls' : 'subs')
    : signal?.kind === 'from' || signal?.kind === 'awaiting_approval' ? 'review'
      : parent ? 'subs' : null
  sections.sort((a, b) => (a.key === lead ? -1 : b.key === lead ? 1 : 0))

  const extras: string[] = []
  if (card && card.alsoIn > 0) extras.push(`Also in ${card.alsoIn} other ${card.alsoIn === 1 ? 'project' : 'projects'}`)
  if (item.state !== 'open' && item.closedReason) extras.push(CLOSED[item.closedReason])

  return (
    <div
      ref={box} tabIndex={-1} className="ydp" role="dialog" aria-label={`#${item.number} ${item.title}`}
      style={{ top, left }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}
    >
      <div className="ydp-head">
        <span className={`yd-ti ${type.tone}`} aria-hidden="true"><Icon name={type.icon} size={12} /></span>
        <span className="ydp-kind">{type.label} #{item.number}</span>
        <span className="ydp-repo">· {item.repo}</span>
        {project && <span className="ydp-pj"><span className={`pm c${project.colorIndex % 6}`} aria-hidden="true" />{project.title}</span>}
      </div>
      <div className="ydp-in">
        <p className="ydp-t">{item.title}</p>
        {signal && (
          <div className="ydp-chips">
            {signal && (
              <span className={`ydp-pill ${PILL[signal.tone]}`}>
                <Icon name={SIGNAL_ICON[signal.kind]} size={12} />
                {failing ? <>Checks failing on #{failing.number}</> : signal.text}
              </span>
            )}
          </div>
        )}
        {loaded.state === 'loading' && (
          <div className="ydp-desc loading" role="status" aria-label="Loading the description"><i /><i /><i /></div>
        )}
        {description && <p className="ydp-desc">{description}</p>}
        {facts.length > 0 && (
          <ul className="ydp-facts">
            {facts.map((f) => (
              <li key={f.key} className={`ydp-fact ${f.tone}`}>
                {f.icon && <Icon name={f.icon} size={12} />}
                {f.bars != null && (
                  <span className="ydp-bars" aria-hidden="true">{[1, 2, 3].map((n) => <i key={n} className={n <= f.bars! ? 'on' : ''} />)}</span>
                )}
                {f.text}
                {f.badge && <b className="ydp-badge">{f.badge}</b>}
              </li>
            ))}
          </ul>
        )}
        {sections.map((s) => <div key={s.key}>{s.node}</div>)}
        {own && <div className="ydp-ask"><AskForReview pull={own} /></div>}
        {extras.length > 0 && <p className="ydp-extra">{extras.join(' · ')}</p>}
      </div>
      <div className="ydp-foot">
        {item.people.length > 0 && <People people={item.people} />}
        <span className="ydp-ago">{ago}</span>
        <span className="ydp-sp" />
        <span className="ydp-ic">
          <button type="button" className="ca-b" aria-label="Open on GitHub" data-tip="Open on GitHub" onClick={() => onOpen(item.url)}>
            <Icon name="mark-github" size={14} />
          </button>
          <button type="button" className="ca-b" aria-label={copied ? 'Link copied' : 'Copy link'} data-tip={copied ? 'Copied' : 'Copy link'} onClick={copy}>
            <Icon name={copied ? 'check' : 'copy'} size={14} />
          </button>
        </span>
      </div>
    </div>
  )
}
