import { use, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Card, WorkItem } from '../../domain/types'
import { updatedAgo } from '../../rules/time'
import { People } from '../board/Card'
import { Collapse } from '../Collapse'
import { PullIcon } from '../PullIcon'
import { canAsk } from '../../rules/askForReview'
import { AskForReview } from '../board/AskForReview'
import { Viewer } from '../viewer'
import { Icon } from '../Icon'
import { pullState } from '../panel/CardPeek'
import { PullLink } from '../PullLink'
import { useScrollFade } from '../useScrollFade'
import { missingText, useDescription } from '../useDescription'

const CLOSED: Record<string, string> = { completed: 'Completed', not_planned: 'Closed as not planned', duplicate: 'Closed as a duplicate' }
/** Open sub-issues the details preview before "Show all". */
const PREVIEW = 4

/**
 * A table row's details, in a row of their own right under it: the open row (a deeper tint, their heading) and its
 * details read as one surface (CSS .rd). Up to two columns, a hairline between: the description, which scrolls past
 * about six lines so the details never grow past that; and the work, the pull requests then a parent's open
 * sub-issues (each opens that sub-issue in the table). Under them one quiet line: who, when it changed, where it
 * lives, then Copy link and Open on GitHub. No boxes; nothing repeats the row's own columns.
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
  const loaded = useDescription(item.id, loadDescription)
  const description = loaded.state === 'loaded' ? loaded.text : null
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

  const viewer = use(Viewer)
  const own = item.kind === 'pr' ? item.pulls.find((p) => canAsk(p, viewer)) : undefined
  const pulls = item.kind === 'pr' ? [] : [...item.pulls].sort((a, b) => pullState(a).rank - pullState(b).rank)
  const parent = card?.parent && card.parent.total > 0 ? card.parent : null
  const rank = (c: NonNullable<typeof parent>['children'][number]) => (c.checksFailing ? 0 : c.lane === 'progress' ? 1 : 2)
  const openKids = parent ? parent.children.filter((c) => c.lane !== 'done').sort((a, b) => rank(a) - rank(b)) : []

  // Who, when and where, on one quiet line under the sections.
  const facts: string[] = [updatedAgo(item.updatedAt, now), item.repo, ...item.labels]
  if (card && card.alsoIn > 0) facts.push(`Also in ${card.alsoIn} other ${card.alsoIn === 1 ? 'project' : 'projects'}`)
  if (item.state !== 'open' && item.closedReason) facts.push(CLOSED[item.closedReason])

  const showDesc = loadDescription !== undefined
  const showWork = pulls.length > 0 || parent !== null

  return (
    <tr className={kid ? 'rd rd-kid' : 'rd'}>
      <td colSpan={columns}>
        <Collapse open className="enter">
          <div className="rd-in" role="region" aria-label={`Details of #${item.number} ${item.title}`}>
            {(showDesc || showWork) && (
              <div className={showDesc && showWork ? 'rd-cols two' : 'rd-cols'}>
                {showDesc && (
                  <Section title="Description" className="rd-desc">
                    <div className="rd-scroll fade-y" ref={fade}>
                      {loaded.state === 'loading' && <div className="rd-shim" role="status" aria-label="Loading the description"><i /><i /><i /></div>}
                      {loaded.state !== 'loading' && (description ? <p>{description}</p> : <p className="rd-none">{missingText(loaded)}</p>)}
                    </div>
                  </Section>
                )}
                {showWork && (
                  <section className="rd-sec rd-work">
                    {pulls.length > 0 && (
                      <div className="rd-part">
                        <Heading title={pulls.length === 1 ? 'Pull request' : 'Pull requests'} aside={pulls.length > 1 ? pulls.length : undefined} />
                        <ul className="rd-list">
                          {pulls.map((p) => {
                            const st = pullState(p)
                            return (
                              <li key={p.number} className={`pr-${p.state}${st.tone === 'bad' ? ' fail' : ''}`}>
                                <PullIcon state={p.state} size={14} />
                                <PullLink number={p.number} url={p.url} onOpen={onOpen} />
                                {canAsk(p, viewer) && <AskForReview pull={p} />}
                                <span className={`rd-st ${st.tone}`}>{st.text}</span>
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    )}
                    {parent && (
                      <div className="rd-part">
                        <Heading title="Sub-issues" aside={`${parent.done} of ${parent.total} done`} />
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
                                  <span className="rd-ell"><span className="nm">#{c.item.number}</span> {c.item.title}</span>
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
                      </div>
                    )}
                  </section>
                )}
              </div>
            )}
            <div className="rd-meta">
              {item.people.length > 0 && <People people={item.people} />}
              {facts.map((f, i) => <span key={i} className="rd-fact">{f}</span>)}
              <span className="rd-acts">
                {own && <AskForReview pull={own} />}
                <button type="button" className="rd-btn" aria-label={copied ? 'Link copied' : 'Copy link'} onClick={copy}>
                  <Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Copied' : 'Copy link'}
                </button>
                <button type="button" className="rd-btn" onClick={() => onOpen?.(item.url)}>
                  <Icon name="mark-github" size={14} />Open on GitHub
                </button>
              </span>
            </div>
          </div>
        </Collapse>
      </td>
    </tr>
  )
}

/** A section's small heading, as the popover's: its name, a count or note on the right. */
function Heading({ title, aside }: { title: string; aside?: ReactNode }) {
  return <h3 className="rd-bh"><span>{title}</span>{aside != null && <span className="rd-ba">{aside}</span>}</h3>
}

/** A section: no box of its own; the details' columns set sections apart with a hairline between them. */
function Section({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  return (
    <section className={`rd-sec ${className}`}>
      <Heading title={title} />
      {children}
    </section>
  )
}
