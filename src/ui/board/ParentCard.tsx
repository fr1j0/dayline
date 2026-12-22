import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { Card as CardModel, Lane, ParentSummary } from '../../domain/types'
import type { CardSize } from '../../rules/cardSize'
import { chooseValues } from '../../rules/projectChoice'
import { CLOSE_MS, Collapse } from '../Collapse'
import { escBelongsElsewhere } from '../escape'
import { Icon } from '../Icon'
import { reducedMotion } from '../motion'
import { NumberLink } from '../NumberLink'
import { Card, CardMeta, CardTitle, LargeFooter, PullLines, SIZE_CLASS, SignalText, cardClass } from './Card'
import { CardActions } from './CardActions'
import { CardDetail } from './CardDetail'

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

/** A sub-issue as the card its details read: its values come from the parent's project first, as in the table. */
function childCard(parent: CardModel, { item, lane, statusLane }: Child): CardModel {
  const values = item.projectValues.find((v) => v.projectId === parent.project?.id) ?? chooseValues(item, null).values
  return {
    key: `${parent.key}/${item.id}`, item, row: 'work', lane, isBug: false, alsoIn: 0, signal: null, parent: null, statusLane,
    project: values ? { id: values.projectId, title: '', colorIndex: 0 } : null,
  }
}

/** One sub-issue: a click opens its details under it, as a card's does; its number opens it on GitHub. */
function ChildRow({ child, parent, open, today, onToggle, onOpen, loadDescription }: {
  child: Child; parent: CardModel; open: boolean; today: Date
  onToggle(id: string): void; onOpen(url: string): void; loadDescription?(id: string): Promise<string | null>
}) {
  const { item, lane } = child
  return (
    <>
      <button
        type="button" className={child.mine ? 'kid' : 'kid not-mine'} data-lane={lane} data-kid={item.id} aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); onToggle(item.id) }}
      >
        <LaneMark lane={lane} />{' '}
        <NumberLink number={item.number} url={item.url} onOpen={onOpen} />{' '}
        <span className={lane === 'done' ? 'kt dn' : 'kt'}>{item.title}</span>
        {child.checksFailing && (
          <span className="st bad"><Icon name="x-circle" size={12} />Checks</span>
        )}
      </button>
      <Collapse open={open} className="kid-d">
        <CardDetail card={childCard(parent, child)} today={today} onOpen={onOpen} loadDescription={loadDescription} />
        {/* The number is the pointer's shortcut only. */}
        <button type="button" className="cdx-link kid-gh" aria-label={`Open #${item.number} on GitHub`} onClick={() => onOpen(item.url)}>
          <Icon name="mark-github" size={12} />Open on GitHub
        </button>
      </Collapse>
    </>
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
 * A parent issue's card. Small, it is any small card. Medium and Large carry a toggle (the progress bar,
 * "2 of 14 done" and a chevron) that opens and closes the sub-issue list; Medium starts folded, Large open.
 * The toggle, the list and "Show all" / "Show fewer" never open the parent on GitHub; Esc inside the open
 * list folds it and returns focus to the toggle. A sub-issue opens in place, one at a time; Esc folds that first.
 */
export function ParentCard({ card, onOpen, size = 'medium', today, glow = false, anchor, expanded, loadDescription }: {
  card: CardModel; onOpen: (url: string) => void; size?: CardSize; today?: Date
  /** On the board: whether the card is open, its details between its own lines and its sub-issues. */
  expanded?: boolean
  loadDescription?(id: string): Promise<string | null>
  /** Its state changed with the latest refresh: it glows once. */
  glow?: boolean
  /** Marks a card the layout guard watches (the first of its column). */
  anchor?: string
}) {
  const large = size === 'large'
  const [listOpen, setListOpen] = useState(large)
  const [all, setAll] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const kidsRef = useRef<HTMLDivElement>(null)
  const [kid, setKid] = useState<string | null>(null)
  const openKid = listOpen && card.parent?.children.some((c) => c.item.id === kid) ? kid : null
  const toggleKid = (id: string) => setKid(openKid === id ? null : id)
  useEffect(() => {
    if (openKid === null) return
    const row = () => kidsRef.current?.querySelector<HTMLElement>(`[data-kid="${CSS.escape(openKid)}"]`)
    // On the window, first: a click in the web view leaves a button without focus, so the Esc may come from anywhere.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || escBelongsElsewhere(e)) return
      e.preventDefault()
      e.stopPropagation()
      setKid(null)
      row()?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', onKey, true)
    // Once unfolded, its details come into the column's view, as little as it takes; the row itself stays in it.
    const t = setTimeout(() => {
      const behavior = reducedMotion() ? 'auto' : 'smooth'
      row()?.nextElementSibling?.scrollIntoView?.({ block: 'nearest', behavior })
    }, CLOSE_MS)
    return () => { window.removeEventListener('keydown', onKey, true); clearTimeout(t) }
  }, [openKid])
  // A new size starts from that size's own fold: large opens the list, medium folds it, "Show all" resets.
  const [shownSize, setShownSize] = useState(size)
  if (shownSize !== size) {
    setShownSize(size)
    setListOpen(large)
    setAll(false)
    setKid(null)
  }
  if (size === 'small') {
    return <Card card={card} onOpen={onOpen} size="small" today={today} glow={glow} anchor={anchor} expanded={expanded} loadDescription={loadDescription} />
  }
  const s = card.parent!
  const { item } = card
  // Stable sort: in progress, then next, then done; the summary's own order holds within each.
  const children = [...s.children].sort((a, b) => ORDER[a.lane] - ORDER[b.lane])
  const listed = listOpen
  const first = children.slice(0, FOLDED)
  const rest = children.slice(FOLDED)
  const shown = !listed ? [] : all ? children : first
  // A failing child that is folded away still shows on the card.
  const hiddenFailure = card.signal?.kind === 'checks_failing' && !shown.some((c) => c.checksFailing)
  const stop = (e: MouseEvent) => e.stopPropagation()
  const foldOnEsc = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !listOpen) return
    e.preventDefault()
    e.stopPropagation()
    setListOpen(false)
    toggleRef.current?.focus()
  }
  const classes = cardClass(`cd pc ${SIZE_CLASS[size]}${card.lane === 'done' ? ' done' : ''}${expanded ? ' open' : ''}`, card, glow)
  const progress = `${s.done} of ${s.total} done`
  const childRow = (c: Child) => (
    <ChildRow
      key={c.item.id} child={c} parent={card} open={openKid === c.item.id} today={today ?? new Date()}
      onToggle={toggleKid} onOpen={onOpen} loadDescription={loadDescription}
    />
  )

  return (
    <article className={classes} data-flip={card.key} data-anchor={anchor} data-peek={card.item.id}>
      <div className="ph">
        <Icon name="issue-tracks" className="pi" />
        <CardTitle number={item.number} url={item.url} onOpen={onOpen} title={item.title} bug={card.isBug} dim={card.dim} lines={large ? 4 : 2} expanded={expanded} />
      </div>
      <button
        ref={toggleRef} type="button" className="pb-b" aria-expanded={listOpen} aria-label={`Sub-issues: ${progress}`}
        onClick={(e) => { e.stopPropagation(); setListOpen(!listOpen); setKid(null) }}
      >
        <Bar s={s} /><span className="pb-t">{progress}</span><Icon name="chevron-down" size={12} className="chev" />
      </button>
      <CardMeta
        card={card}
        signals={(
          <span className="sts">
            {hiddenFailure && card.signal && <SignalText signal={card.signal} />}
            {s.bugCount > 0 && (
              <span className="st bad"><Icon name="bug" size={12} />{s.bugCount} {s.bugCount === 1 ? 'bug' : 'bugs'}</span>
            )}
            {s.unfetched > 0 && <span className="st muted">{s.unfetched} not loaded</span>}
          </span>
        )}
      />
      {expanded !== undefined && (
        <Collapse open={expanded} className="cdx-fold">
          <CardDetail card={card} size={size} today={today ?? new Date()} onOpen={onOpen} loadDescription={loadDescription} />
        </Collapse>
      )}
      {children.length > 0 && (
        <Collapse open={listed}>
          {/* Its own region: a click in it (a gap, Show all) is never a click on the card. */}
          <div className="kids" ref={kidsRef} onClick={stop} onKeyDown={foldOnEsc}>
            {first.map(childRow)}
            {rest.length > 0 && (
              <>
                <Collapse open={all}>
                  {rest.map(childRow)}
                </Collapse>
                <button
                  type="button" className="more" aria-expanded={all}
                  onClick={(e) => { e.stopPropagation(); setAll(!all); if (all && rest.some((c) => c.item.id === openKid)) setKid(null) }}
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
      <CardActions url={item.url} onOpen={onOpen} className="cd-ca" focusable />
    </article>
  )
}
