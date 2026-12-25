import { use } from 'react'
import type { Card } from '../../domain/types'
import { canAsk } from '../../rules/askForReview'
import { urgentSignal, type CardSize } from '../../rules/cardSize'
import { cardValues } from '../../rules/signal'
import { updatedAgo } from '../../rules/time'
import { Icon } from '../Icon'
import { pullState } from '../panel/CardPeek'
import { missingText, useDescription } from '../useDescription'
import { Viewer } from '../viewer'
import { AskForReview } from './AskForReview'

const SHOWN_PEOPLE = 3

/** "Mon, 21 Dec": the day a date-only field names, read at noon so no time zone moves it. */
const dayText = (ymd: string) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/**
 * An open card's details, in the card itself, under its own lines (the board's answer to a click, as the table's
 * row details are): only what the card does not already say. The start of the description; the due date, unless the
 * card's signal gives it; an issue's pull requests with their state, unless a large card lists them; who is on it and
 * when it changed, that last unless a large card says it; and that its lane was only guessed, when it was. A parent's sub-issues stay in its own list, below.
 * Each open pull request of mine that needs a review can be asked for: beside its number, or on a line of its own where the
 * card is the pull request or lists them itself.
 */
export function CardDetail({ card, size = 'medium', today, onOpen, loadDescription, link = false }: {
  card: Card; size?: CardSize; today: Date
  /** A sub-issue's: they end with a way to GitHub, beside when it changed, and the people take a line of their own. */
  link?: boolean
  onOpen(url: string): void
  loadDescription?(id: string): Promise<string | null>
}) {
  const { item } = card
  const loaded = useDescription(item.id, loadDescription)
  const description = loaded.state === 'loaded' ? loaded.text : null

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

  return (
    <div className="cdx" role="region" aria-label={`Details of #${item.number} ${item.title}`}>
      {loadDescription && (
        loaded.state === 'loading'
          ? <div className="cdx-shim" role="status" aria-label="Loading the description"><i /><i /><i /></div>
          : <p className={description ? 'cdx-desc' : 'cdx-desc none'}>{description ?? missingText(loaded)}</p>
      )}
      {due && (
        <div className="cdx-row"><Icon name="calendar" size={12} /><span className="cdx-t">Due {dayText(due)}</span></div>
      )}
      {pulls.length > 0 && (
        <ul className="cdx-prs" aria-label="Pull requests">
          {pulls.map((p) => {
            const st = pullState(p)
            return (
              <li key={p.number} className="cdx-row">
                <Icon name={p.state === 'merged' ? 'git-merge' : 'git-pull-request'} size={12} className={p.state === 'merged' ? 'i-mrg' : 'i-ok'} />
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
    </div>
  )
}
