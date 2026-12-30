import { useId, useState, type CSSProperties, type ReactNode } from 'react'
import type { Card as CardModel, Lane, Person, PullSignal, Signal } from '../../domain/types'
import { urgentSignal, type CardSize, type UrgentSignal } from '../../rules/cardSize'
import type { CardChange } from '../../rules/changed'
import { raisedOn } from '../../rules/raised'
import { cardValues } from '../../rules/signal'
import { extraStatus } from '../../rules/statusPill'
import { statusTone } from '../../rules/statusTone'
import { updatedAgo } from '../../rules/time'
import { CardActions } from './CardActions'
import { CardDescription, CardDetail, CardFacts } from './CardDetail'
import { arrived, changedPart, ChangeTag } from '../ChangeTag'
import { Collapse } from '../Collapse'
import { PullIcon } from '../PullIcon'
import { Icon, type OcticonName } from '../Icon'
import { NumberLink } from '../NumberLink'

const SIGNAL_ICON: Partial<Record<Signal['kind'], OcticonName>> = {
  checks_failing: 'x-circle', overdue: 'alert', due_soon: 'calendar', awaiting_approval: 'clock', changes_requested: 'file-diff',
  merged: 'git-merge', approved: 'check', from: 'clock',
}
const TONE_CLASS: Record<Signal['tone'], string> = {
  bad: 'bad', warn: 'due', muted: 'muted', merged: 'merged', ok: 'ok', review: 'muted',
}

export function SignalText({ signal, className = '' }: { signal: Signal; className?: string }) {
  const icon = SIGNAL_ICON[signal.kind]
  // The review colour is for a review it still needs; one asked of me is already in its own group.
  const tone = signal.kind === 'awaiting_approval' ? 'rv' : TONE_CLASS[signal.tone]
  return (
    <span className={`st ${tone}${className}`}>
      {icon && <Icon name={icon} size={12} />}
      {signal.text}
    </span>
  )
}

/** The lane's colour on pills, tints and legend marks. */
export const LANE_TONE: Record<Lane, 'next' | 'doing' | 'done'> = { next: 'next', progress: 'doing', done: 'done' }

/** The card's project status, as a pill in its value's colour (statusTone), only when it says more than the column does. */
export function StatusPill({ card, change }: { card: CardModel; change?: CardChange }) {
  const shown = extraStatus(card.lane, cardValues(card)?.status?.option)
  // Coloured by what the status means, not by the column: an open PR's "Backlog" stays Backlog's colour.
  return shown ? <span className={`spill ${statusTone(shown, card.statusLane ?? card.lane)}${changedPart(change, 'status')}`}>{shown}</span> : null
}

const SHOWN_PEOPLE = 3
const HUES = 5

/** "ana-r" is AR, "sam" is S: one letter per part of the login, two at most. */
function initials(login: string): string {
  return login.split(/[-_.]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('')
}

/** The same login always gets the same tint. */
function hue(login: string): number {
  let h = 0
  for (const ch of login) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % HUES
}

/** A GitHub avatar; offline or refused, the login's initials stand in, on a tint of one hue. */
function Avatar({ person }: { person: Person }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <span className={`av av-x h${hue(person.login)}`} role="img" aria-label={person.login} title={person.login}>
        {initials(person.login)}
      </span>
    )
  }
  return (
    <img
      className="av" src={person.avatarUrl} alt={person.login} title={person.login} width={20} height={20}
      referrerPolicy="no-referrer" onError={() => setFailed(true)}
    />
  )
}

/** Up to three overlapping avatars, then how many more. */
export function People({ people }: { people: Person[] }) {
  if (people.length === 0) return null
  const rest = people.slice(SHOWN_PEOPLE)
  return (
    <span className="avs">
      {people.slice(0, SHOWN_PEOPLE).map((p) => <Avatar key={p.login} person={p} />)}
      {rest.length > 0 && <span className="av-more" title={rest.map((p) => p.login).join(', ')}>+{rest.length}</span>}
    </span>
  )
}

/** The project's square colour mark, as in legends; for a repository, GitHub's code icon, as a grey square reads as one more project. */
function Mark({ project }: { project: CardModel['project'] }) {
  return project ? <span className={`pm c${project.colorIndex % 6}`} aria-hidden="true" /> : <Icon name="code" size={12} className="i-repo nb" />
}

/** The card's project; in none, as most pull requests are, its repository, beside the code icon. */
export function ProjectTag({ card }: { card: CardModel }) {
  const { repo } = card.item
  const noun = card.alsoIn === 1 ? 'project' : 'projects'
  return (
    // The tooltip carries the whole name when it is cut.
    <span className="pj" title={card.project?.title ?? `${repo}, in no project`}>
      <Mark project={card.project} />
      <span className="pj-n">{card.project?.title ?? repo.slice(repo.indexOf('/') + 1)}</span>
      {card.alsoIn > 0 && <span className="also" title={`Also in ${card.alsoIn} more ${noun}`}>+{card.alsoIn} {noun}</span>}
    </span>
  )
}

/** A medium or large card's first line: its project, and its number, which opens it on GitHub. */
export function CardTop({ card, onOpen, numberId }: { card: CardModel; onOpen(url: string): void; numberId: string }) {
  return (
    <div className="cd-top">
      <ProjectTag card={card} />
      <NumberLink id={numberId} number={card.item.number} url={card.item.url} onOpen={onOpen} />
    </div>
  )
}

/** Room for the card's hover buttons beside its number, which must not cover it. */
export const numberRoom = (card: CardModel) => ({ '--num': `${String(card.item.number).length + 2}ch` }) as CSSProperties

/** What was raised on it that does not block it, in amber, each with its own icon and count: failing optional checks, then open comments. */
function RaisedCounts({ card }: { card: CardModel }) {
  const { optional, comments, said } = raisedOn(card.item)
  return (
    <>
      <RaisedCount icon="x-circle" count={optional.length} said={said.optional} />
      <RaisedCount icon="comment" count={comments} said={said.comments} />
    </>
  )
}

/** The words, for a screen reader and the tooltip, start with the count. */
function RaisedCount({ icon, count, said }: { icon: OcticonName; count: number; said: string }) {
  if (count === 0) return null
  return <span className="st due raised" title={said}><Icon name={icon} size={12} /><span aria-hidden="true">{count}</span><span className="vh">{said}</span></span>
}

/**
 * Where the card stands: its signal (or `signals`, when the card has its own) and how much was raised; then its status, unless it
 * says no more than the column, and the people on it. Open, the signal takes a tint of its tone.
 */
export function CardStatus({ card, signals, change }: { card: CardModel; signals?: ReactNode; change?: CardChange }) {
  const signal = signals === undefined ? card.signal && <SignalText signal={card.signal} className={changedPart(change, 'signal')} /> : signals
  const pill = <StatusPill card={card} change={change} />
  return (
    <div className="ft">
      <span className="ft-l">{signal || pill}<RaisedCounts card={card} /></span>
      <span className="ft-r">{signal && pill}<People people={card.item.people} /></span>
    </div>
  )
}

/** Shown on hover: a click opens the item on GitHub. */

/** What a screen reader hears after a dimmed card's name, saying why it is dimmed. */
export const DIM_NOTE: Record<NonNullable<CardModel['dim']>, string> = { now: 'as it is now' }

/** The card's classes, with `dim` while a browsed day de-emphasises it and `chg-card` while it shows it is new or changed column. */
export const cardClass = (base: string, card: CardModel, change?: CardChange) => `${base}${card.dim ? ' dim' : ''}${arrived(change) ? ' chg-card' : ''}`

/** The visually hidden reason a card is dimmed, after its title. */
export function DimNote({ dim }: { dim: CardModel['dim'] }) {
  return dim ? <span className="vh">, {DIM_NOTE[dim]}</span> : null
}

/**
 * The title is the card's button: J and K focus it, Enter and Space press it,
 * and its text (number and title) is its name. A click anywhere on the card
 * reaches the same handler, but for the number, which opens the item on GitHub. A bug shows the bug icon first;
 * a small card puts its project mark first, and its number in the title. The others have the number above (`numberId`). A clamped title keeps the whole
 * title in the tooltip.
 */
export function CardTitle({ number, url, onOpen, title, bug = false, dim, project, lines, expanded, numberId }: {
  /** The number's own element, where the title does not hold it: the button is named by both. */
  numberId?: string
  number: number; url: string; onOpen(url: string): void; title: string; bug?: boolean; dim?: CardModel['dim']
  /** On the board, whether the card is open: the title is the button that opens and folds it. */
  expanded?: boolean
  /** Small cards: the project mark before the number. */
  project?: CardModel['project']
  /** The most lines the title may take; small cards take one, with an ellipsis. */
  lines?: 1 | 2 | 4
}) {
  const id = useId()
  const text = (
    <>
      {project !== undefined && <Mark project={project} />}
      {bug && <Icon name="bug" size={12} className="i-bad nb" />}
      {!numberId && <><NumberLink number={number} url={url} onOpen={onOpen} />{' '}</>}{title}<DimNote dim={dim} />
    </>
  )
  return (
    <div className="tt">
      <button type="button" className="tl" data-card="" aria-expanded={expanded} aria-labelledby={numberId && `${numberId} ${id}`} title={lines ? `#${number} ${title}` : undefined}>
        {/* The clamp box must hold the text itself: a button lays out as one atomic box. */}
        {lines ? <span id={id} className={`tc l${lines}`}>{text}</span> : text}
      </button>
    </div>
  )
}

const URGENT_ICON: Record<UrgentSignal['kind'], OcticonName> = {
  overdue: 'alert', checks_failing: 'x-circle', needs_me: 'eye', due_soon: 'calendar',
}
const URGENT_TONE: Record<UrgentSignal['tone'], string> = { bad: 'bad', warn: 'due', review: 'rv' }

/** A small card's one signal, the most urgent fact; also each part of a folded group's summary. */
export function UrgentText({ signal, className = '' }: { signal: UrgentSignal; className?: string }) {
  return <span className={`st ${URGENT_TONE[signal.tone]}${className}`}><Icon name={URGENT_ICON[signal.kind]} size={12} />{signal.text}</span>
}

const CHECKS_TEXT: Record<PullSignal['checks'], { text: string; tone: string; icon: OcticonName } | null> = {
  fail: { text: 'Checks failing', tone: 'bad', icon: 'x-circle' },
  pending: { text: 'Checks running', tone: 'due', icon: 'clock' },
  pass: { text: 'Checks passing', tone: 'ok', icon: 'check' },
  none: null,
}
const REVIEW_TEXT: Record<NonNullable<PullSignal['reviewDecision']>, { text: string; tone: string }> = {
  approved: { text: 'Approved', tone: 'ok' },
  changes_requested: { text: 'Changes requested', tone: 'bad' },
  review_required: { text: 'Needs review', tone: 'rv' },
}

/** A large card's linked pull requests, one line each: number, state, checks and review. Each opens its pull. */
export function PullLines({ pulls, onOpen, change }: { pulls: PullSignal[]; onOpen: (url: string) => void; change?: CardChange }) {
  if (pulls.length === 0) return null
  return (
    <ul className="prl" aria-label="Pull requests">
      {pulls.map((p) => {
        const checks = p.state === 'open' ? CHECKS_TEXT[p.checks] : null
        const review = p.state === 'open' && p.reviewDecision ? REVIEW_TEXT[p.reviewDecision] : null
        const state = p.state === 'merged' ? 'Merged' : p.state === 'closed' ? 'Not merged' : p.isDraft ? 'Draft' : null
        return (
          <li key={p.number}>
            <button type="button" className={`prl-b${changedPart(change, `pull:${p.number}`, `checks:${p.number}`, `review:${p.number}`)}`} onClick={(e) => { e.stopPropagation(); onOpen(p.url) }}>
              <PullIcon state={p.state} />
              <span className="nm">#{p.number}</span>
              {state && <span className={p.state === 'merged' ? 'merged' : 'muted'}>{state}</span>}
              {checks && <span className={`st ${checks.tone}`}><Icon name={checks.icon} size={12} />{checks.text}</span>}
              {review && <span className={`st ${review.tone}`}>{review.text}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const SHOWN_LABELS = 4

/** A large card's last line: its labels on the left, when it last changed on the right, unless it is done. */
export function LargeFooter({ card, today }: { card: CardModel; today: Date }) {
  const { labels } = card.item
  const done = card.lane === 'done'
  if (done && labels.length === 0) return null
  return (
    <div className="lg-ft">
      {labels.length > 0 && (
        <span className="lbls">
          {labels.slice(0, SHOWN_LABELS).map((l) => <span key={l} className="lbl">{l}</span>)}
          {labels.length > SHOWN_LABELS && <span className="lbl-more" title={labels.slice(SHOWN_LABELS).join(', ')}>+{labels.length - SHOWN_LABELS}</span>}
        </span>
      )}
      {!done && <span className="cd-upd">{updatedAgo(card.item.updatedAt, today)}</span>}
    </div>
  )
}

/** The class each board size adds to the card. */
export const SIZE_CLASS: Record<CardSize, string> = { small: 'sm', medium: 'md', large: 'lg' }

/**
 * One card, in the board's three sizes.
 * - Small: one line, the title with the project mark and bug icon, then the most urgent signal.
 * - Medium (the default): the project and number, the title on up to two lines, then where it stands (CardStatus).
 * - Large: the same with the title on up to four lines, then each pull request, its labels and when it changed.
 * Open, the last two put the description under the title, and the facts on a band at the bottom: the ticket's words, where it
 * stands, then the details.
 */
export function Card({ card, onOpen, size = 'medium', today, change, anchor, expanded, still, loadDescription }: {
  card: CardModel; onOpen: (url: string) => void; size?: CardSize
  /** On the board: whether the card is open, its details unfolded under its own lines. Undefined elsewhere. */
  expanded?: boolean
  loadDescription?(id: string): Promise<string | null>
  /** For the small card's signal and the large card's "Updated"; the board's own time. */
  today?: Date
  /** What the last refresh changed on it, to mark. */
  change?: CardChange
  /** Only there for the eye (Done's faded earlier cards): no place in the board to slide from. */
  still?: boolean
  /** Marks a card the layout guard watches (the first of its column). */
  anchor?: string
}) {
  const { item } = card
  const done = card.lane === 'done' ? ' done' : ''
  const now = today ?? new Date()
  const open = expanded ? ' open' : ''
  const numberId = useId()
  if (size === 'small') {
    const signal = urgentSignal(card, now)
    return (
      <article className={cardClass(`cd sm${done}${open}`, card, change)} data-flip={still ? undefined : card.key} data-anchor={anchor} data-peek={item.id}>
        <CardTitle number={item.number} url={item.url} onOpen={onOpen} title={item.title} bug={card.isBug} dim={card.dim} project={card.project} lines={1} expanded={expanded} />
        {signal && <UrgentText signal={signal} className={changedPart(change, 'signal')} />}
        {expanded !== undefined && (
          <Collapse open={expanded} className="cdx-fold">
            <CardDetail card={card} size={size} today={now} onOpen={onOpen} loadDescription={loadDescription} />
          </Collapse>
        )}
        <CardActions url={item.url} onOpen={onOpen} className="cd-ca" focusable />
        <ChangeTag change={change} />
      </article>
    )
  }
  const large = size === 'large'
  return (
    <article className={cardClass(`cd ${SIZE_CLASS[size]}${done}${open}`, card, change)} data-flip={still ? undefined : card.key} data-anchor={anchor} data-peek={item.id} style={numberRoom(card)}>
      <CardTop card={card} onOpen={onOpen} numberId={numberId} />
      <CardTitle numberId={numberId} number={item.number} url={item.url} onOpen={onOpen} title={item.title} bug={card.isBug} dim={card.dim} lines={large ? 4 : 2} expanded={expanded} />
      {expanded !== undefined && <CardDescription open={expanded} card={card} loadDescription={loadDescription} />}
      <CardStatus card={card} change={change} />
      {large && <PullLines pulls={item.pulls} onOpen={onOpen} change={change} />}
      {large && <LargeFooter card={card} today={now} />}
      {expanded !== undefined && <CardFacts open={expanded} card={card} size={size} today={now} onOpen={onOpen} />}
      <CardActions url={item.url} onOpen={onOpen} className="cd-ca" focusable />
      <ChangeTag change={change} />
    </article>
  )
}
