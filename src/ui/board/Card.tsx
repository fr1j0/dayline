import type { Card as CardModel, Signal } from '../../domain/types'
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

/**
 * The title is the card's button: J and K focus it, Enter and Space press it,
 * and its text (number and title) is its name. A click anywhere on the card
 * reaches the same handler.
 */
export function CardTitle({ number, title }: { number: number; title: string }) {
  return (
    <div className="tt">
      <button type="button" className="tl" data-card="">
        <span className="nm">#{number}</span>{' '}{title}
      </button>
    </div>
  )
}

export function Card({ card, onOpen }: { card: CardModel; onOpen: (url: string) => void }) {
  const { item } = card
  const classes = ['cd', card.isBug && 'bug', card.lane === 'done' && 'done'].filter(Boolean).join(' ')
  return (
    <article className={classes} onClick={() => onOpen(item.url)}>
      <CardTitle number={item.number} title={item.title} />
      <div className="ft">
        <ProjectTag card={card} />
        {card.signal && <SignalText signal={card.signal} />}
      </div>
    </article>
  )
}
