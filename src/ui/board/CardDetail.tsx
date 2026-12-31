import { use, type ReactNode } from 'react'
import type { Card } from '../../domain/types'
import { canAsk } from '../../rules/askForReview'
import { urgentSignal, type CardSize } from '../../rules/cardSize'
import { raisedOn } from '../../rules/raised'
import { cardValues, reviewOf } from '../../rules/signal'
import { updatedAgo } from '../../rules/time'
import { Collapse } from '../Collapse'
import { PullIcon } from '../PullIcon'
import { Icon, type OcticonName } from '../Icon'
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

/** On a medium or large card: its facts, on a band of their own at the bottom, when it has any. */
export function CardFacts({ open, ...props }: Omit<Props, 'link'> & { open: boolean }) {
  const { facts, pulls, asks } = useFacts(props)
  if (facts.length + pulls.length + asks.length === 0 && !props.card.unsureOf) return null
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

interface Fact {
  name: string; value: ReactNode; tone?: 'ok' | 'bad' | 'due'; title?: string
  /** What the folded card counts or says with an icon has the same one here, in the same tone. */
  icon?: OcticonName
}

/** Failing checks, in words: the one that failed by name, several by count, with every name in the tooltip. */
const failed = (names: string[]) => ({ text: names.length === 1 ? `${names[0]} failed` : `${names.length} checks failed`, title: names.join(', ') })

/**
 * An item's facts by name, always in this order, so each keeps its place: how its checks went and which optional ones failed, its review, the comments still
 * open, when it changed unless it is done, then its due date when it has one the card's signal does not give. An issue's pull requests are listed
 * with their own state, and a large card lists its pulls and says when it changed itself: there, only what that leaves out.
 * A pull request of mine that needs a review can be asked for: where its review would be said, beside its number in the
 * list, or on a line each (`asks`) when a large card has several.
 */
function useFacts({ card, size = 'medium', today, link = false }: Omit<Props, 'onOpen'>) {
  const { item } = card
  const large = size === 'large'
  const viewer = use(Viewer)
  const pulls = item.kind === 'pr' || large ? [] : [...item.pulls].sort((a, b) => pullState(a).rank - pullState(b).rank)
  const asks = pulls.length > 0 ? [] : item.pulls.filter((p) => canAsk(p, viewer))
  const raised = raisedOn(item)
  // The pull request this card is, while it can still be merged: the one whose checks and review nothing else here says.
  const own = item.kind === 'pr' && !large ? item.pulls.find((p) => p.state === 'open' && !p.isDraft) : undefined
  const review = own && reviewOf(item)
  // A small card's one signal may be the due date itself; a larger card's own signal, too.
  const shown = size === 'small' ? urgentSignal(card, today) : card.signal
  const signalSaysDue = shown?.kind === 'overdue' || shown?.kind === 'due_soon'
  const target = cardValues(card)?.targetDate ?? null

  const facts: Fact[] = []
  if (raised.blocking.length > 0) {
    const { text, title } = failed(raised.blocking)
    facts.push({ name: 'Checks', value: text, title, tone: 'bad', icon: 'x-circle' })
  } else if (raised.optional.length > 0) {
    // Its own fact, next: "Passed" beside it would be one more thing to weigh.
  } else if (own?.checks === 'pass') facts.push({ name: 'Checks', value: 'Passed', tone: 'ok' })
  else if (own?.checks === 'pending') facts.push({ name: 'Checks', value: 'Running' })
  else if (own?.checks === 'fail') facts.push({ name: 'Checks', value: 'Failing', tone: 'bad', icon: 'x-circle' })

  if (raised.optional.length > 0) {
    const names = raised.optional.join(', ')
    // Two still fit by name; more are counted, as on the folded card.
    facts.push({ name: 'Optional checks', value: raised.optional.length > 2 ? `${raised.optional.length} failed` : names, title: names, tone: 'due', icon: 'x-circle' })
  }

  if (asks.length === 1) facts.push({ name: 'Review', value: <AskForReview pull={asks[0]} /> })
  else if (review) {
    const tone = review.tone === 'ok' || review.tone === 'bad' ? review.tone : undefined
    facts.push({ name: 'Review', value: review.kind === 'awaiting_approval' ? 'Needed' : review.text, tone })
  }
  if (raised.comments > 0) facts.push({ name: 'Comments', value: `${raised.comments} open`, tone: 'due', icon: 'comment' })
  else if (own?.comments === 0) facts.push({ name: 'Comments', value: <i>None</i> })
  // A sub-issue says it beside its way to GitHub. Of done work it says nothing useful.
  if (!large && !link && card.lane !== 'done') facts.push({ name: 'Updated', value: updatedAgo(item.updatedAt, today).replace(/^Updated /, '') })
  if (target && card.lane !== 'done' && !signalSaysDue) facts.push({ name: 'Due', value: dayText(target) })
  const people = item.people.map((p) => p.login)
  const who = people.length > SHOWN_PEOPLE ? `${people.slice(0, SHOWN_PEOPLE).join(', ')} +${people.length - SHOWN_PEOPLE}` : people.join(', ')
  // The other cards show their people.
  if (size === 'small' && !link && who) facts.push({ name: 'Who', value: who, title: people.join(', ') })
  return { facts, pulls, asks: asks.length > 1 ? asks : [], who }
}

function Facts(props: Props) {
  const { card, today, onOpen, link = false } = props
  const { item } = card
  const viewer = use(Viewer)
  const { facts, pulls, asks, who } = useFacts(props)
  return (
    <>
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
      {asks.map((p) => <div key={p.number} className="cdx-row"><AskForReview pull={p} named /></div>)}
      {facts.length > 0 && (
        <dl className="facts">
          {facts.map((f) => (
            <div key={f.name}>
              <dt>{f.name}</dt>
              <dd className={f.icon ? `mk ${f.tone}` : f.tone} title={f.title}>{f.icon ? <><Icon name={f.icon} size={12} /><span>{f.value}</span></> : f.value}</dd>
            </div>
          ))}
        </dl>
      )}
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
          {card.lane !== 'done' && <span className="cdx-upd">{updatedAgo(item.updatedAt, today)}</span>}
        </div>
      )}
    </>
  )
}
