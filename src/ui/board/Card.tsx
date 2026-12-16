import { useState } from 'react'
import type { Card as CardModel, Lane, Person, Signal } from '../../domain/types'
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
const LANE_LABEL: Record<Lane, string> = { next: 'Next', progress: 'In progress', done: 'Done' }

/** The card's status in its project, else the lane's name, in the lane's colour. */
export function StatusPill({ card, laneLabel }: { card: CardModel; laneLabel?: string }) {
  const status = card.project
    ? card.item.projectValues.find((v) => v.projectId === card.project!.id)?.status?.option
    : undefined
  return <span className={`spill ${LANE_TONE[card.lane]}`}>{status ?? laneLabel ?? LANE_LABEL[card.lane]}</span>
}

const SHOWN_PEOPLE = 3

/** A GitHub avatar; offline or refused, the login's initial stands in. */
function Avatar({ person }: { person: Person }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return <span className="av av-x" role="img" aria-label={person.login} title={person.login}>{person.login[0]?.toUpperCase()}</span>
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

/** The card's last line: its status pill, and the people on it. */
export function CardFooter({ card, laneLabel }: { card: CardModel; laneLabel?: string }) {
  return (
    <div className="cf">
      <StatusPill card={card} laneLabel={laneLabel} />
      <People people={card.item.people} />
    </div>
  )
}

export function ProjectTag({ card }: { card: CardModel }) {
  return (
    <span className="pj">
      {card.project?.title ?? 'No project'}
      {card.alsoIn > 0 && (
        <span className="also">Also in {card.alsoIn} more {card.alsoIn === 1 ? 'project' : 'projects'}</span>
      )}
    </span>
  )
}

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
 * reaches the same handler. A bug shows the bug icon right before its number.
 */
export function CardTitle({ number, title, bug = false, dim }: {
  number: number; title: string; bug?: boolean; dim?: CardModel['dim']
}) {
  return (
    <div className="tt">
      <button type="button" className="tl" data-card="">
        {bug && <Icon name="bug" size={12} className="i-bad nb" />}
        <span className="nm">#{number}</span>{' '}{title}<DimNote dim={dim} />
      </button>
    </div>
  )
}

export function Card({ card, onOpen, laneLabel }: {
  card: CardModel; onOpen: (url: string) => void
  /** The lane's name as the board shows it, for a card with no project status. */
  laneLabel?: string
}) {
  const { item } = card
  return (
    <article className={cardClass(card.lane === 'done' ? 'cd done' : 'cd', card)} onClick={() => onOpen(item.url)}>
      <CardTitle number={item.number} title={item.title} bug={card.isBug} dim={card.dim} />
      <div className="ft">
        <ProjectTag card={card} />
        {card.signal && <SignalText signal={card.signal} />}
      </div>
      <CardFooter card={card} laneLabel={laneLabel} />
    </article>
  )
}
