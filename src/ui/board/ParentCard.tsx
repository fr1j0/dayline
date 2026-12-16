import { useState } from 'react'
import type { Card as CardModel, Lane, ParentSummary } from '../../domain/types'
import { Icon } from '../Icon'
import { CardFooter, CardTitle, ProjectTag, SignalText, cardClass } from './Card'

const FOLDED = 5
const ORDER: Record<Lane, number> = { progress: 0, next: 1, done: 2 }
type Child = ParentSummary['children'][number]

function LaneMark({ lane }: { lane: Lane }) {
  if (lane === 'progress') return <span className="kp"><Icon name="dot-fill" size={12} /></span>
  if (lane === 'done') return <span className="kd"><Icon name="check" size={12} /></span>
  return <span className="kt2"><Icon name="circle" size={12} /></span>
}

function ChildRow({ child, onOpen }: { child: Child; onOpen: (url: string) => void }) {
  const { item, lane } = child
  return (
    <button
      type="button" className={child.mine ? 'kid' : 'kid not-mine'} data-lane={lane}
      onClick={(e) => { e.stopPropagation(); onOpen(item.url) }}
    >
      <LaneMark lane={lane} />{' '}
      <span className="nm">#{item.number}</span>{' '}
      <span className={lane === 'done' ? 'kt dn' : 'kt'}>{item.title}</span>
      {child.checksFailing && (
        <span className="st bad"><Icon name="x-circle" size={12} />Checks</span>
      )}
    </button>
  )
}

export function ParentCard({ card, onOpen, laneLabel }: {
  card: CardModel; onOpen: (url: string) => void
  /** The lane's name as the board shows it, for a card with no project status. */
  laneLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const s = card.parent!
  const { item } = card
  // Stable sort: in progress, then next, then done; the summary's own order holds within each.
  const children = [...s.children].sort((a, b) => ORDER[a.lane] - ORDER[b.lane])
  const shown = open ? children : children.slice(0, FOLDED)
  // A failing child that is folded away still shows on the card.
  const hiddenFailure = card.signal?.kind === 'checks_failing' && !shown.some((c) => c.checksFailing)
  const classes = cardClass(card.lane === 'done' ? 'cd pc done' : 'cd pc', card)

  return (
    <article className={classes} onClick={() => onOpen(item.url)}>
      <div className="ph">
        <Icon name="issue-tracks" className="pi" />
        <CardTitle number={item.number} title={item.title} bug={card.isBug} dim={card.dim} />
      </div>
      <div className="pb" aria-hidden="true">
        <i className="d" style={{ flexGrow: s.done }} />
        <i className="p" style={{ flexGrow: s.progress }} />
        <i className="t" style={{ flexGrow: s.next }} />
      </div>
      <div className="ft">
        <ProjectTag card={card} />
        <span className="sts">
          {hiddenFailure && card.signal && <SignalText signal={card.signal} />}
          {s.bugCount > 0 && (
            <span className="st bad"><Icon name="bug" size={12} />{s.bugCount} {s.bugCount === 1 ? 'bug' : 'bugs'}</span>
          )}
          {s.unfetched > 0 && <span className="st muted">{s.unfetched} not loaded</span>}
          <span className="st muted">{s.done} of {s.total} done</span>
        </span>
      </div>
      <CardFooter card={card} laneLabel={laneLabel} />
      {children.length > 0 && (
        <div className="kids">
          {shown.map((c) => <ChildRow key={c.item.id} child={c} onOpen={onOpen} />)}
          {children.length > FOLDED && (
            <button
              type="button" className="more"
              onClick={(e) => { e.stopPropagation(); setOpen(!open) }}
            >
              {open ? 'Show fewer' : `Show all ${children.length}`}
            </button>
          )}
        </div>
      )}
    </article>
  )
}
