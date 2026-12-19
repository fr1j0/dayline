import type { Lane } from '../domain/types'

/** A status pill's colour: the board's column colours, and purple for any review status. */
export type StatusTone = 'next' | 'doing' | 'done' | 'review'

const LANE: Record<Lane, StatusTone> = { next: 'next', progress: 'doing', done: 'done' }

/**
 * The one colour a status value takes wherever it shows (board card, table, preview): purple when it names a review
 * ("In review"), else the colour of the column it means (`lane`, from statusLane), never the column the item sits in.
 */
export function statusTone(option: string, lane: Lane): StatusTone {
  return /review/i.test(option) ? 'review' : LANE[lane]
}
