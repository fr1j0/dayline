import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Card, WorkItem } from '../../domain/types'
import { updatedAgo } from '../../rules/time'
import { People } from '../board/Card'
import { Collapse } from '../Collapse'
import { Icon } from '../Icon'
import { pullState } from '../panel/CardPeek'
import { useScrollFade } from '../useScrollFade'

const CLOSED: Record<string, string> = { completed: 'Completed', not_planned: 'Closed as not planned', duplicate: 'Closed as a duplicate' }
/** Open sub-issues the details preview before "Show all". */
const PREVIEW = 4

/**
 * A table row's details, in a row of their own right under it: the row and its details read as one surface (CSS
 * .rd). Columns, each only when it has something: the description in a white box that scrolls past about six lines,
 * so the details never grow past that; the pull requests as outlined chips and a parent's open sub-issues as a ruled
 * list (each opens that sub-issue in the table); where it lives as label/value pairs. Each a section as the popover
 * draws it. A footer, as the popover's: who, when it changed, then Open on GitHub and Copy link. Nothing repeats the row's own columns.
 */
export function RowDetail({ item, card, columns, kid, now, kidsOpen, onOpen, onOpenSub, onShowAll, loadDescription }: {
  item: WorkItem
  /** The board's card for a card row; a sub-issue row has none. */
  card: Card | null
  /** How many table columns the details span. */
  columns: number
  kid: boolean
  now: Date
  /** Whether the parent's sub-issue rows show, for "Show all" / "Hide". */
  kidsOpen: boolean
  onOpen?(url: string): void
  onOpenSub(id: string): void
  onShowAll(): void
  loadDescription?(id: string): Promise<string | null>
}) {
  const [description, setDescription] = useState<string | null | 'loading'>(loadDescription ? 'loading' : null)
  useEffect(() => {
    if (!loadDescription) return
    let live = true
    setDescription('loading')
    loadDescription(item.id).then((t) => { if (live) setDescription(t?.trim() || null) }, () => { if (live) setDescription(null) })
    return () => { live = false }
  }, [item.id, loadDescription])
  const fade = useScrollFade<HTMLDivElement>('y')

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

  const pulls = item.kind === 'pr' ? [] : [...item.pulls].sort((a, b) => pullState(a).rank - pullState(b).rank)
  const parent = card?.parent && card.parent.total > 0 ? card.parent : null
  const rank = (c: NonNullable<typeof parent>['children'][number]) => (c.checksFailing ? 0 : c.lane === 'progress' ? 1 : 2)
  const openKids = parent ? parent.children.filter((c) => c.lane !== 'done').sort((a, b) => rank(a) - rank(b)) : []

  const facts: [string, string][] = []
  facts.push(['Repo', item.repo])
  if (item.labels.length > 0) facts.push(['Labels', item.labels.join(', ')])
  if (card && card.alsoIn > 0) facts.push(['Also in', `${card.alsoIn} other ${card.alsoIn === 1 ? 'project' : 'projects'}`])
  if (item.state !== 'open' && item.closedReason) facts.push(['Closed', CLOSED[item.closedReason]])

  const showDesc = loadDescription !== undefined
  const showMid = pulls.length > 0 || parent !== null
  const parts = [showDesc && 'desc', showMid && 'mid', 'facts'].filter(Boolean).join(' ')

  return (
    <tr className={kid ? 'rd rd-kid' : 'rd'}>
      <td colSpan={columns}>
        <Collapse open className="enter">
          <div className="rd-in" role="region" aria-label={`Details of #${item.number} ${item.title}`}>
            <div className="rd-cols" data-parts={parts}>
              {showDesc && (
                <Box title="Description" className="rd-desc">
                  <div className="rd-scroll fade-y" ref={fade}>
                    {description === 'loading' && <div className="rd-shim" aria-label="Loading the description"><i /><i /><i /></div>}
                    {description !== 'loading' && (description ? <p>{description}</p> : <p className="rd-none">No description</p>)}
                  </div>
                </Box>
              )}
              {showMid && (
                <div className="rd-mid">
                  {pulls.length > 0 && (
                    <Box title={pulls.length === 1 ? 'Pull request' : 'Pull requests'} aside={pulls.length > 1 ? pulls.length : undefined}>
                      <ul className="rd-list">
                        {pulls.map((p) => {
                          const st = pullState(p)
                          return (
                            <li key={p.number} className={`pr-${p.state}${st.tone === 'bad' ? ' fail' : ''}`}>
                              <Icon name={p.state === 'merged' ? 'git-merge' : 'git-pull-request'} size={14} />
                              <button type="button" className="rd-link" aria-label={`Open #${p.number} on GitHub`} onClick={() => onOpen?.(p.url)}>#{p.number}</button>
                              <span className={`rd-st ${st.tone}`}>{st.text}</span>
                            </li>
                          )
                        })}
                      </ul>
                    </Box>
                  )}
                  {parent && (
                    <Box title="Sub-issues" aside={`${parent.done} of ${parent.total} done`}>
                      <span className="rd-bar" aria-hidden="true"><i style={{ width: `${(100 * parent.done) / parent.total}%` }} /></span>
                      {openKids.length > 0 && (
                        <ul className="rd-list">
                          {openKids.slice(0, PREVIEW).map((c) => (
                            <li key={c.item.id} className={c.checksFailing ? 'fail' : `lane-${c.lane}`}>
                              <button
                                type="button" className="rd-sub" aria-label={`Open #${c.item.number} ${c.item.title}`}
                                onClick={() => onOpenSub(c.item.id)}
                              >
                                <Icon name={c.checksFailing ? 'x-circle' : c.lane === 'progress' ? 'dot-fill' : 'circle'} size={14} />
                                <span className="nm">#{c.item.number}</span>
                                <span className="rd-ell">{c.item.title}</span>
                                {c.checksFailing && <span className="rd-st bad">Checks failing</span>}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {parent.children.length > 0 && (
                        <button type="button" className="rd-all" aria-expanded={kidsOpen} onClick={onShowAll}>
                          {kidsOpen ? 'Hide sub-issues' : `Show all ${parent.children.length} sub-issues`}
                        </button>
                      )}
                    </Box>
                  )}
                </div>
              )}
              <Box title="Details" className="rd-facts">
                <dl>{facts.map(([k, v]) => [<dt key={`${k}-t`}>{k}</dt>, <dd key={`${k}-d`}>{v}</dd>])}</dl>
              </Box>
            </div>
            <div className="rd-foot">
              {item.people.length > 0 && <People people={item.people} />}
              <span className="rd-ago">{updatedAgo(item.updatedAt, now)}</span>
              <span className="rd-ic">
                <button type="button" className="ca-b" aria-label="Open on GitHub" onClick={() => onOpen?.(item.url)}>
                  <Icon name="mark-github" size={14} />
                </button>
                <button type="button" className="ca-b" aria-label={copied ? 'Link copied' : 'Copy link'} onClick={copy}>
                  <Icon name={copied ? 'check' : 'copy'} size={14} />
                </button>
              </span>
            </div>
          </div>
        </Collapse>
      </td>
    </tr>
  )
}

/** A section as the popover draws one: a soft well with a small heading, a count or note on its right. */
function Box({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={className ? `rd-box ${className}` : 'rd-box'}>
      <h3 className="rd-bh"><span>{title}</span>{aside != null && <span className="rd-ba">{aside}</span>}</h3>
      {children}
    </section>
  )
}
