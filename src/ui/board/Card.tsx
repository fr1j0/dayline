import { useState, type ReactNode } from 'react'
import type { Card as CardModel, Lane, Person, PullSignal, Signal } from '../../domain/types'
import { urgentSignal, type CardSize, type UrgentSignal } from '../../rules/cardSize'
import { cardNote } from '../../rules/note'
import { extraStatus } from '../../rules/statusPill'
import { updatedAgo } from '../../rules/time'
import { Icon, type OcticonName } from '../Icon'

const SIGNAL_ICON: Partial<Record<Signal['kind'], OcticonName>> = {
  checks_failing: 'x-circle', overdue: 'alert', due_soon: 'calendar', awaiting_approval: 'clock',
  merged: 'git-merge', approved: 'check', from: 'clock',
}
const TONE_CLASS: Record<Signal['tone'], string> = {
  bad: 'bad', warn: 'due', muted: 'muted', merged: 'merged', ok: 'ok', review: 'muted',
}

export function SignalText({ signal }: { signal: Signal }) {
  const icon = SIGNAL_ICON[signal.kind]
  return (
    <span className={`st ${TONE_CLASS[signal.tone]}`}>
      {icon && <Icon name={icon} size={12} />}
      {signal.text}
    </span>
  )
}

/** The lane's colour on pills, tints and legend marks. */
export const LANE_TONE: Record<Lane, 'next' | 'doing' | 'done'> = { next: 'next', progress: 'doing', done: 'done' }

/** The card's project status, as a pill in the lane's colour, only when it says more than the column does. */
export function StatusPill({ card }: { card: CardModel }) {
  const status = card.project
    ? card.item.projectValues.find((v) => v.projectId === card.project!.id)?.status?.option
    : undefined
  const shown = extraStatus(card.lane, status)
  return shown ? <span className={`spill ${LANE_TONE[card.lane]}`}>{shown}</span> : null
}

const SHOWN_PEOPLE = 3
const HUES = 5

/** "ana-r" is AR, "sam" is S: one letter per part of the login, two at most. */
function initials(login: string): string {
  return login.split(/[-_.]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('')
}

/** The same login always gets the same tint. */
function hue(login: string): number {
  let h = 0
  for (const ch of login) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % HUES
}

/** A GitHub avatar; offline or refused, the login's initials stand in, on a tint of one hue. */
function Avatar({ person }: { person: Person }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <span className={`av av-x h${hue(person.login)}`} role="img" aria-label={person.login} title={person.login}>
        {initials(person.login)}
      </span>
    )
  }
  return (
    <img
      className="av" src={person.avatarUrl} alt={person.login} title={person.login} width={20} height={20}
      referrerPolicy="no-referrer" onError={() => setFailed(true)}
    />
  )
}

/** Up to three overlapping avatars, then how many more. */
export function People({ people }: { people: Person[] }) {
  if (people.length === 0) return null
  const rest = people.slice(SHOWN_PEOPLE)
  return (
    <span className="avs">
      {people.slice(0, SHOWN_PEOPLE).map((p) => <Avatar key={p.login} person={p} />)}
      {rest.length > 0 && <span className="av-more" title={rest.map((p) => p.login).join(', ')}>+{rest.length}</span>}
    </span>
  )
}

/** The project's square colour mark, the same on cards and in legends. */
export const markClass = (project: CardModel['project']) => `pm ${project ? `c${project.colorIndex % 6}` : 'none'}`

export function ProjectTag({ card }: { card: CardModel }) {
  const noun = card.alsoIn === 1 ? 'project' : 'projects'
  return (
    // The tooltip carries the name when a narrow medium card hides it beside the colour mark.
    <span className="pj" title={card.project?.title ?? 'No project'}>
      <span className={markClass(card.project)} aria-hidden="true" />
      <span className="pj-n">{card.project?.title ?? 'No project'}</span>
      {card.alsoIn > 0 && <span className="also" title={`Also in ${card.alsoIn} more ${noun}`}>+{card.alsoIn} {noun}</span>}
    </span>
  )
}

/**
 * The card's meta row: the project (with any status worth a pill) on the left; on the right its signal,
 * or `signals` when the card has several, then the people on it.
 */
export function CardMeta({ card, signals }: { card: CardModel; signals?: ReactNode }) {
  return (
    <div className="ft">
      <span className="ft-l"><ProjectTag card={card} /><StatusPill card={card} /></span>
      <span className="ft-r">
        {signals ?? (card.signal && <SignalText signal={card.signal} />)}
        <People people={card.item.people} />
      </span>
    </div>
  )
}

/** Shown on hover: a click opens the item on GitHub. */
export const OpenMark = () => <Icon name="link-external" size={12} className="cd-go" />

/** What a screen reader hears after a dimmed card's name, saying why it is dimmed. */
export const DIM_NOTE: Record<NonNullable<CardModel['dim']>, string> = { not_due: 'not due this day', now: 'as it is now' }

/** The card's classes, with `dim` while a browsed day de-emphasises it and `glow` while it shows it changed. */
export const cardClass = (base: string, card: CardModel, glow = false) => `${base}${card.dim ? ' dim' : ''}${glow ? ' glow' : ''}`

/** The visually hidden reason a card is dimmed, after its title. */
export function DimNote({ dim }: { dim: CardModel['dim'] }) {
  return dim ? <span className="vh">, {DIM_NOTE[dim]}</span> : null
}

/**
 * The title is the card's button: J and K focus it, Enter and Space press it,
 * and its text (number and title) is its name. A click anywhere on the card
 * reaches the same handler. A bug shows the bug icon right before its number;
 * a compact card puts its project mark first and clamps to `lines`, with the
 * whole title in the tooltip.
 */
export function CardTitle({ number, title, bug = false, dim, project, lines }: {
  number: number; title: string; bug?: boolean; dim?: CardModel['dim']
  /** Compact and small cards: the project mark before the number. */
  project?: CardModel['project']
  /** The most lines the title may take; small cards take one, with an ellipsis. */
  lines?: 1 | 2 | 3 | 4
}) {
  const text = (
    <>
      {project !== undefined && <span className={markClass(project)} aria-hidden="true" />}
      {bug && <Icon name="bug" size={12} className="i-bad nb" />}
      <span className="nm">#{number}</span>{' '}{title}<DimNote dim={dim} />
    </>
  )
  return (
    <div className="tt">
      <button type="button" className="tl" data-card="" title={lines ? `#${number} ${title}` : undefined}>
        {/* The clamp box must hold the text itself: a button lays out as one atomic box. */}
        {lines ? <span className={`tc l${lines}`}>{text}</span> : text}
      </button>
    </div>
  )
}

const URGENT_ICON: Record<UrgentSignal['kind'], OcticonName> = {
  overdue: 'alert', checks_failing: 'x-circle', needs_me: 'eye', due_soon: 'calendar',
}
const URGENT_TONE: Record<UrgentSignal['tone'], string> = { bad: 'bad', warn: 'due', review: 'rv' }

/** A small card's one signal, the most urgent fact; also each part of a folded group's summary. */
export function UrgentText({ signal }: { signal: UrgentSignal }) {
  return <span className={`st ${URGENT_TONE[signal.tone]}`}><Icon name={URGENT_ICON[signal.kind]} size={12} />{signal.text}</span>
}

const CHECKS_TEXT: Record<PullSignal['checks'], { text: string; tone: string; icon: OcticonName } | null> = {
  fail: { text: 'Checks failing', tone: 'bad', icon: 'x-circle' },
  pending: { text: 'Checks running', tone: 'due', icon: 'clock' },
  pass: { text: 'Checks passing', tone: 'ok', icon: 'check' },
  none: null,
}
const REVIEW_TEXT: Record<NonNullable<PullSignal['reviewDecision']>, { text: string; tone: string }> = {
  approved: { text: 'Approved', tone: 'ok' },
  changes_requested: { text: 'Changes requested', tone: 'bad' },
  review_required: { text: 'Review required', tone: 'muted' },
}

/** A large card's linked pull requests, one line each: number, state, checks and review. Each opens its pull. */
export function PullLines({ pulls, onOpen }: { pulls: PullSignal[]; onOpen: (url: string) => void }) {
  if (pulls.length === 0) return null
  return (
    <ul className="prl" aria-label="Pull requests">
      {pulls.map((p) => {
        const checks = p.state === 'open' ? CHECKS_TEXT[p.checks] : null
        const review = p.state === 'open' && p.reviewDecision ? REVIEW_TEXT[p.reviewDecision] : null
        const state = p.state === 'merged' ? 'Merged' : p.state === 'closed' ? 'Closed' : p.isDraft ? 'Draft' : null
        return (
          <li key={p.number}>
            <button type="button" className="prl-b" onClick={(e) => { e.stopPropagation(); onOpen(p.url) }}>
              <Icon name={p.state === 'merged' ? 'git-merge' : 'git-pull-request'} size={12} className={p.state === 'merged' ? 'i-mrg' : 'i-ok'} />
              <span className="nm">#{p.number}</span>
              {state && <span className={p.state === 'merged' ? 'merged' : 'muted'}>{state}</span>}
              {checks && <span className={`st ${checks.tone}`}><Icon name={checks.icon} size={12} />{checks.text}</span>}
              {review && <span className={`st ${review.tone}`}>{review.text}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const SHOWN_LABELS = 4

/** A large card's last line: its labels on the left, when it last changed on the right. */
export function LargeFooter({ card, today }: { card: CardModel; today: Date }) {
  const { labels } = card.item
  return (
    <div className="lg-ft">
      {labels.length > 0 && (
        <span className="lbls">
          {labels.slice(0, SHOWN_LABELS).map((l) => <span key={l} className="lbl">{l}</span>)}
          {labels.length > SHOWN_LABELS && <span className="lbl-more" title={labels.slice(SHOWN_LABELS).join(', ')}>+{labels.length - SHOWN_LABELS}</span>}
        </span>
      )}
      <span className="cd-upd">{updatedAgo(card.item.updatedAt, today)}</span>
    </div>
  )
}

/** The class each board size adds to the card. */
export const SIZE_CLASS: Record<CardSize, string> = { small: 'sm', medium: 'md', large: 'lg' }

/**
 * One card, in the board's three sizes and "Your day"'s compact one.
 * - Small: one line, the title with the project mark and bug icon, then the most urgent signal.
 * - Medium (the default): the title on up to two lines, then one meta line (project, pill, signal, people).
 * - Large: the title on up to four lines, the meta row, each pull request, then labels and when it changed.
 * - Compact ("Your day"): the title with the project mark, and one line for the most urgent fact.
 */
export function Card({ card, onOpen, size = 'medium', today, glow = false, anchor }: {
  card: CardModel; onOpen: (url: string) => void; size?: CardSize | 'compact'
  /** For the small card's signal and the large card's "Updated"; the board's own time. */
  today?: Date
  /** Its state changed with the latest refresh: it glows once. */
  glow?: boolean
  /** Marks a card the layout guard watches (the first of its column). */
  anchor?: string
}) {
  const { item } = card
  const done = card.lane === 'done' ? ' done' : ''
  const open = () => onOpen(item.url)
  if (size === 'compact') {
    const note = cardNote(card)
    return (
      <article className={cardClass(`cd compact${done}`, card, glow)} data-flip={card.key} data-anchor={anchor} onClick={open}>
        <CardTitle
          number={item.number} title={item.title} bug={card.isBug} dim={card.dim} project={card.project}
          lines={note ? 2 : 3}
        />
        {note && <span className={`cd-note ${note.tone}`}>{note.text}</span>}
      </article>
    )
  }
  const now = today ?? new Date()
  if (size === 'small') {
    const signal = urgentSignal(card, now)
    return (
      <article className={cardClass(`cd sm${done}`, card, glow)} data-flip={card.key} data-anchor={anchor} onClick={open}>
        <CardTitle number={item.number} title={item.title} bug={card.isBug} dim={card.dim} project={card.project} lines={1} />
        {signal && <UrgentText signal={signal} />}
      </article>
    )
  }
  const large = size === 'large'
  return (
    <article className={cardClass(`cd ${SIZE_CLASS[size]}${done}`, card, glow)} data-flip={card.key} data-anchor={anchor} onClick={open}>
      <OpenMark />
      <CardTitle number={item.number} title={item.title} bug={card.isBug} dim={card.dim} lines={large ? 4 : 2} />
      <CardMeta card={card} />
      {large && <PullLines pulls={item.pulls} onOpen={onOpen} />}
      {large && <LargeFooter card={card} today={now} />}
    </article>
  )
}
