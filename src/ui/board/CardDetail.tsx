import { use } from 'react'
import type { Card } from '../../domain/types'
import { canAsk } from '../../rules/askForReview'
import { urgentSignal, type CardSize } from '../../rules/cardSize'
import { raisedOn } from '../../rules/raised'
import { cardValues, reviewOf } from '../../rules/signal'
import { updatedAgo } from '../../rules/time'
import { Collapse } from '../Collapse'
import { PullIcon } from '../PullIcon'
import { Icon } from '../Icon'
import { pullState } from '../panel/CardPeek'
import { missingText, useDescription } from '../useDescription'
import { Viewer } from '../viewer'
import { AskForReview } from './AskForReview'

const SHOWN_PEOPLE = 3

/** "Mon, 21 Dec": the day a date-only field names, read at noon so no time zone moves it. */
const dayText = (ymd: string) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

type Load = (id: string) => Promise<string | null>

/** The start of the description, or what stands in for it. */
function Description({ id, load }: { id: string; load?: Load }) {
  const loaded = useDescription(id, load)
  if (!load) return null
  if (loaded.state === 'loading') return <div className="cdx-shim" role="status" aria-label="Loading the description"><i /><i /><i /></div>
  const text = loaded.state === 'loaded' ? loaded.text : null
  return <p className={text ? 'cdx-desc' : 'cdx-desc none'}>{text ?? missingText(loaded)}</p>
}

/** On a medium or large card: the description, under the title. */
export function CardDescription({ card, open, loadDescription }: { card: Card; open: boolean; loadDescription?: Load }) {
  return loadDescription && <Collapse open={open} className="cd-desc"><Description id={card.item.id} load={loadDescription} /></Collapse>
}

/** On a medium or large card: its facts, on a band of their own at the bottom. */
export function CardFacts({ open, ...props }: Omit<Props, 'link'> & { open: boolean }) {
  return (
    <Collapse open={open} className="cd-facts">
      <div className="cdx" role="region" aria-label={labelOf(props.card)}><Facts {...props} /></div>
    </Collapse>
  )
}

interface Props {
  card: Card; size?: CardSize; today: Date
  /** A sub-issue's: they end with a way to GitHub, beside when it changed, and the people take a line of their own. */
  link?: boolean
  onOpen(url: string): void
}
const labelOf = ({ item }: Card) => `Details of #${item.number} ${item.title}`

/** A small card's details, and a sub-issue's, all in one place: the start of the description, then the facts. */
export function CardDetail({ loadDescription, ...props }: Props & { loadDescription?: Load }) {
  return (
    <div className="cdx" role="region" aria-label={labelOf(props.card)}>
      <Description id={props.card.item.id} load={loadDescription} />
      <Facts {...props} />
    </div>
  )
}

const REVIEW_KINDS = ['approved', 'changes_requested', 'awaiting_approval']
const REVIEW_ICON = { approved: 'check', changes_requested: 'file-diff', awaiting_approval: 'clock' } as const

/**
 * An item's facts, only what the card does not already say. What fails and what was raised on its pull requests, and how a pull
 * request's review stands when the card's signal says something else; the due date, unless that signal gives it; an issue's pull
 * requests with their state, unless a large card lists them; who is on it and
 * when it changed, that last unless a large card says it; and that its lane was only guessed, when it was. A parent's sub-issues stay in its own list.
 * Each open pull request of mine that needs a review can be asked for: beside its number, or on a line of its own where the
 * card is the pull request or lists them itself.
 */
function Facts({ card, size = 'medium', today, onOpen, link = false }: Props) {
  const { item } = card
  const large = size === 'large'
  const target = cardValues(card)?.targetDate ?? null
  // A small card's one signal may be the due date itself; a larger card's own signal, too.
  const shown = size === 'small' ? urgentSignal(card, today) : card.signal
  const signalSaysDue = shown?.kind === 'overdue' || shown?.kind === 'due_soon'
  const due = target && card.lane !== 'done' && !signalSaysDue ? target : null
  const pulls = item.kind === 'pr' || large ? [] : [...item.pulls].sort((a, b) => pullState(a).rank - pullState(b).rank)
  const viewer = use(Viewer)
  const asks = pulls.length > 0 ? [] : item.pulls.filter((p) => canAsk(p, viewer))
  const people = item.people.map((p) => p.login)
  const who = people.length > SHOWN_PEOPLE
    ? `${people.slice(0, SHOWN_PEOPLE).join(', ')} +${people.length - SHOWN_PEOPLE}`
    : people.join(', ')

  const raised = raisedOn(item)
  const review = item.kind === 'pr' && !large && item.state === 'open' && !(shown && REVIEW_KINDS.includes(shown.kind)) ? reviewOf(item) : null

  return (
    <>
      {raised.blocking.length > 0 && <div className="cdx-row"><Icon name="x-circle" size={12} className="i-bad" /><span className="cdx-t cdx-r">{raised.blocking.join(', ')}</span></div>}
      {review && <div className={`cdx-row ${review.tone}`}><Icon name={REVIEW_ICON[review.kind as keyof typeof REVIEW_ICON]} size={12} />{review.text}</div>}
      {raised.said.map((said, i) => (
        <div key={said} className="cdx-row"><Icon name={i === 0 && raised.optional.length > 0 ? 'x-circle' : 'comment'} size={12} /><span className="cdx-r">{said}</span></div>
      ))}
      {due && (
        <div className="cdx-row"><Icon name="calendar" size={12} /><span className="cdx-t">Due {dayText(due)}</span></div>
      )}
      {pulls.length > 0 && (
        <ul className="cdx-prs" aria-label="Pull requests">
          {pulls.map((p) => {
            const st = pullState(p)
            return (
              <li key={p.number} className="cdx-row">
                <PullIcon state={p.state} />
                <button type="button" className="cdx-link" aria-label={`Open #${p.number} on GitHub`} onClick={() => onOpen(p.url)}>
                  #{p.number}
                </button>
                {canAsk(p, viewer) && <AskForReview pull={p} />}
                <span className={`cdx-st ${st.tone}`}>{st.text}</span>
              </li>
            )
          })}
        </ul>
      )}
      {asks.map((p) => <div key={p.number} className="cdx-row"><AskForReview pull={p} named={asks.length > 1} /></div>)}
      {card.unsureOf && (
        <div className="cdx-row cdx-unsure">
          <Icon name="question" size={12} />
          <span className="cdx-t">Dayline doesn't know “{card.unsureOf}”, so this is in Next. Choose its lane in Settings.</span>
        </div>
      )}
      {link && who && (
        <div className="cdx-row"><Icon name="person" size={12} /><span className="cdx-who cdx-t">{who}</span></div>
      )}
      {link && (
        <div className="cdx-row cdx-ft">
          {/* The number is the pointer's shortcut only; this is the keyboard's too. */}
          <button type="button" className="cdx-link kid-gh" aria-label={`Open #${item.number} on GitHub`} onClick={() => onOpen(item.url)}>
            <Icon name="mark-github" size={12} />Open on GitHub
          </button>
          <span className="cdx-upd">{updatedAgo(item.updatedAt, today)}</span>
        </div>
      )}
      {!link && (who || !large) && (
        <div className="cdx-row cdx-ft">
          {who && <span className="cdx-who">{who}</span>}
          {!large && <span className="cdx-upd">{updatedAgo(item.updatedAt, today)}</span>}
        </div>
      )}
    </>
  )
}
