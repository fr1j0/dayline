import { useState, type ReactNode } from 'react'
import type { Card as CardModel, Lane, Person, Signal } from '../../domain/types'
import { cardNote } from '../../rules/note'
import { extraStatus } from '../../rules/statusPill'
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
    <span className="pj">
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

/** The card's classes, with `dim` while a browsed day de-emphasises it. */
export const cardClass = (base: string, card: CardModel) => `${base}${card.dim ? ' dim' : ''}`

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
  /** Compact cards only: the project mark before the number. */
  project?: CardModel['project']
  /** Compact cards only: the most lines the title may take. */
  lines?: 2 | 3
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

/**
 * One card, in two sizes. The board's full card has the title, then the meta row (project, pill, signal,
 * people). "Your day" uses the compact one: the title with the project mark, and one line for the most
 * urgent fact.
 */
export function Card({ card, onOpen, size = 'full' }: {
  card: CardModel; onOpen: (url: string) => void; size?: 'full' | 'compact'
}) {
  const { item } = card
  const base = `cd${size === 'compact' ? ' compact' : ''}${card.lane === 'done' ? ' done' : ''}`
  if (size === 'compact') {
    const note = cardNote(card)
    return (
      <article className={cardClass(base, card)} onClick={() => onOpen(item.url)}>
        <CardTitle
          number={item.number} title={item.title} bug={card.isBug} dim={card.dim} project={card.project}
          lines={note ? 2 : 3}
        />
        {note && <span className={`cd-note ${note.tone}`}>{note.text}</span>}
      </article>
    )
  }
  return (
    <article className={cardClass(base, card)} onClick={() => onOpen(item.url)}>
      <OpenMark />
      <CardTitle number={item.number} title={item.title} bug={card.isBug} dim={card.dim} />
      <CardMeta card={card} />
    </article>
  )
}
