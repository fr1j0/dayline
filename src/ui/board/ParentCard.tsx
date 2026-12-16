import { useState } from 'react'
import type { Card as CardModel, Lane, ParentSummary } from '../../domain/types'
import type { CardSize } from '../../rules/cardSize'
import { Collapse } from '../Collapse'
import { Icon } from '../Icon'
import { Card, CardMeta, CardTitle, LargeFooter, OpenMark, PullLines, SIZE_CLASS, SignalText, cardClass } from './Card'

/** Sub-issues listed before "Show all N". */
const FOLDED = 8
const ORDER: Record<Lane, number> = { progress: 0, next: 1, done: 2 }
type Child = ParentSummary['children'][number]

/** Each sub-issue's lane by shape as well as colour: a dot in progress, a ring next, a filled check done. */
const LANE_MARK: Record<Lane, { icon: 'dot-fill' | 'circle' | 'check-circle-fill'; tone: string }> = {
  progress: { icon: 'dot-fill', tone: 'kp' },
  next: { icon: 'circle', tone: 'kt2' },
  done: { icon: 'check-circle-fill', tone: 'kd' },
}

function LaneMark({ lane }: { lane: Lane }) {
  const { icon, tone } = LANE_MARK[lane]
  return <span className={`km ${tone}`}><Icon name={icon} size={12} /></span>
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

function Bar({ s }: { s: ParentSummary }) {
  return (
    <span className="pb" aria-hidden="true" title={`${s.done} done, ${s.progress} in progress, ${s.next} next`}>
      <i className="d" style={{ flexGrow: s.done }} />
      <i className="p" style={{ flexGrow: s.progress }} />
      <i className="t" style={{ flexGrow: s.next }} />
    </span>
  )
}

/**
 * A parent issue's card. Small, it is any small card. Medium folds its sub-issues to the progress bar and
 * "2 of 14 done"; the bar opens the list. Large shows the bar, the list open, and the large card's extras.
 */
export function ParentCard({ card, onOpen, size = 'medium', today, glow = false }: {
  card: CardModel; onOpen: (url: string) => void; size?: CardSize; today?: Date
  /** Its state changed with the latest refresh: it glows once. */
  glow?: boolean
}) {
  const large = size === 'large'
  const [listOpen, setListOpen] = useState(large)
  const [all, setAll] = useState(false)
  // A new size starts from that size's own fold: large opens the list, medium folds it, "Show all" resets.
  const [shownSize, setShownSize] = useState(size)
  if (shownSize !== size) {
    setShownSize(size)
    setListOpen(large)
    setAll(false)
  }
  if (size === 'small') return <Card card={card} onOpen={onOpen} size="small" today={today} glow={glow} />
  const s = card.parent!
  const { item } = card
  // Stable sort: in progress, then next, then done; the summary's own order holds within each.
  const children = [...s.children].sort((a, b) => ORDER[a.lane] - ORDER[b.lane])
  const listed = large || listOpen
  const first = children.slice(0, FOLDED)
  const rest = children.slice(FOLDED)
  const shown = !listed ? [] : all ? children : first
  // A failing child that is folded away still shows on the card.
  const hiddenFailure = card.signal?.kind === 'checks_failing' && !shown.some((c) => c.checksFailing)
  const classes = cardClass(`cd pc ${SIZE_CLASS[size]}${card.lane === 'done' ? ' done' : ''}`, card, glow)
  const progress = `${s.done} of ${s.total} done`

  return (
    <article className={classes} data-flip={card.key} onClick={() => onOpen(item.url)}>
      <OpenMark />
      <div className="ph">
        <Icon name="issue-tracks" className="pi" />
        <CardTitle number={item.number} title={item.title} bug={card.isBug} dim={card.dim} lines={large ? 4 : 2} />
      </div>
      {large
        ? <div className="pbw"><Bar s={s} /></div>
        : (
          <button
            type="button" className="pb-b" aria-expanded={listOpen} aria-label={`Sub-issues: ${progress}`}
            onClick={(e) => { e.stopPropagation(); setListOpen(!listOpen) }}
          >
            <Bar s={s} /><span className="pb-t">{progress}</span><Icon name="chevron-down" size={12} className="chev" />
          </button>
        )}
      <CardMeta
        card={card}
        signals={(
          <span className="sts">
            {hiddenFailure && card.signal && <SignalText signal={card.signal} />}
            {s.bugCount > 0 && (
              <span className="st bad"><Icon name="bug" size={12} />{s.bugCount} {s.bugCount === 1 ? 'bug' : 'bugs'}</span>
            )}
            {s.unfetched > 0 && <span className="st muted">{s.unfetched} not loaded</span>}
            {large && <span className="st muted">{progress}</span>}
          </span>
        )}
      />
      {children.length > 0 && (
        <Collapse open={listed}>
          <div className="kids">
            {first.map((c) => <ChildRow key={c.item.id} child={c} onOpen={onOpen} />)}
            {rest.length > 0 && (
              <>
                <Collapse open={all}>
                  {rest.map((c) => <ChildRow key={c.item.id} child={c} onOpen={onOpen} />)}
                </Collapse>
                <button
                  type="button" className="more" aria-expanded={all}
                  onClick={(e) => { e.stopPropagation(); setAll(!all) }}
                >
                  {all ? 'Show fewer' : `Show all ${children.length}`}
                </button>
              </>
            )}
          </div>
        </Collapse>
      )}
      {large && <PullLines pulls={item.pulls} onOpen={onOpen} />}
      {large && <LargeFooter card={card} today={today ?? new Date()} />}
    </article>
  )
}
