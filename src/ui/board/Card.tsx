import type { KeyboardEvent } from 'react'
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

/** Click and Enter open the card's item. */
export function openProps(url: string, onOpen: (url: string) => void) {
  return {
    tabIndex: 0,
    'data-card': '',
    onClick: () => onOpen(url),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' && e.target === e.currentTarget) {
        e.preventDefault()
        onOpen(url)
      }
    },
  }
}

export function Card({ card, onOpen }: { card: CardModel; onOpen: (url: string) => void }) {
  const { item } = card
  const classes = ['cd', card.isBug && 'bug', card.lane === 'done' && 'done'].filter(Boolean).join(' ')
  return (
    <article className={classes} aria-label={`#${item.number} ${item.title}`} {...openProps(item.url, onOpen)}>
      <div className="tt"><span className="nm">#{item.number}</span>{item.title}</div>
      <div className="ft">
        <ProjectTag card={card} />
        {card.signal && <SignalText signal={card.signal} />}
      </div>
    </article>
  )
}
