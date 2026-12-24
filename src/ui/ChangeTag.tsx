import type { Lane } from '../domain/types'
import type { CardChange } from '../rules/changed'

const FROM: Record<Lane, { text: string; tone: string }> = {
  next: { text: 'From Next', tone: 'next' }, progress: { text: 'From In progress', tone: 'doing' }, done: { text: 'From Done', tone: 'done' },
}

/** A card or row that is new, or changed column: marked as a whole. */
export const arrived = (change: CardChange | undefined): boolean => !!change && (change.isNew || change.from !== null)
/** The class for a part of a card that stayed in its column, when a refresh changed that part. */
export const changedPart = (change: CardChange | undefined, ...parts: string[]): string =>
  change && !arrived(change) && parts.some((p) => change.parts.has(p)) ? ' chg' : ''

/** What a refresh did to a card: "New", or the column it came from, in that column's colour. */
export function ChangeTag({ change }: { change: CardChange | undefined }) {
  if (!change || !arrived(change)) return null
  if (!change.from) return <span className="chg-tag">New</span>
  const { text, tone } = FROM[change.from]
  return <span className={`chg-tag ${tone}`}>{text}</span>
}
