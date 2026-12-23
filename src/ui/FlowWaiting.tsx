import type { ReadKind, ReadProgress } from '../data/reads'
import { TEAM_WEEKS } from '../rules/team'
import { clockTime } from '../rules/time'
import { useReadProgress } from '../state/readProgress'
import { Icon } from './Icon'
import { useNow } from './useNow'

const MINUTE = 60_000
/** The ring is a clock's hour: GitHub's limit is by the hour, so it is never more than full. */
const HOUR = 60
const R = 44
const ROUND = 2 * Math.PI * R

const LINES = <div className="fw-lines"><i /><i /><i /></div>
const BARS = <div className="fw-bars"><i /><i /><i /><i /><i /></div>
const YOUR_CELLS = ['Throughput', 'PR cycle time', 'Review time', 'Work in progress']
const TEAM_CELLS = ['Reviews', 'Waiting now', 'With a teammate']

/** The page to come, as plain shapes: the panels in their places, no numbers, nothing to read. */
function PageBehind({ team }: { team: boolean }) {
  return (
    <div className={`mt-grid fw-page${team ? ' team' : ''}`} aria-hidden="true">
      <div className="mt-panel mt-strip mt-wide">
        {(team ? TEAM_CELLS : YOUR_CELLS).map((t) => (
          <div key={t} className="mt-cell"><p>{t}</p><div className="fw-cell"><i /><i /></div></div>
        ))}
      </div>
      {team
        ? (
          <>
            <div className="mt-panel mt-half"><p>Give and take</p>{LINES}{LINES}</div>
            <div className="mt-panel mt-half"><p>When you overlap</p>{LINES}{LINES}</div>
            <div className="mt-panel mt-wide"><p>Merged without a teammate</p>{LINES}</div>
          </>
        )
        : (
          <>
            <div className="mt-panel mt-half">
              <p>Cycle time per merged PR</p>
              <svg className="fw-curve" viewBox="0 0 300 100" preserveAspectRatio="none">
                <path d="M0 80C40 60 60 85 100 55S170 60 200 35S270 40 300 20" />
              </svg>
            </div>
            <div className="mt-panel mt-half"><p>Open work by age</p>{BARS}</div>
            <div className="mt-panel mt-wide"><p>Your open pull requests</p>{LINES}</div>
            <div className="mt-panel mt-half"><p>Finished per week</p>{BARS}</div>
            <div className="mt-panel mt-half"><p>Review requests to you</p>{LINES}</div>
          </>
        )}
    </div>
  )
}

/** What of the viewer's is read, the longest to come first, so the line changes little. */
const READING: [ReadKind, string][] = [
  ['merged', 'your merged pull requests'], ['reviews', 'the reviews you gave'], ['waiting', 'what waits for your review'],
  ['open', 'your open pull requests'], ['issues', 'the issues you closed'], ['teams', 'which teams you are in'],
]
function readingLine(progress: ReadProgress | null, team: boolean): string {
  if (!team) return `Reading ${READING.find(([kind]) => !progress || progress.waiting.includes(kind))?.[1] ?? 'your board'}`
  const n = progress?.found ?? 0
  return n === 0 ? `Reading ${TEAM_WEEKS} weeks of pull requests` : `${n.toLocaleString('en')} pull ${n === 1 ? 'request' : 'requests'} read so far`
}

/**
 * Flow on its way: the page to come, faded, under a card with a ring that fills as GitHub answers and a line on what is
 * read. `read` names the read; `board`: that one is done, only the board's own data is still to come.
 */
export function FlowLoading({ read, team = false, board = false }: { read: string; team?: boolean; board?: boolean }) {
  const progress = useReadProgress(read)
  const part = board ? 1 : progress?.part ?? 0
  return (
    <div className="fw">
      <PageBehind team={team} />
      <div className="fw-card fw-load">
        <div className="fw-ring" role="progressbar" aria-label="Loading Flow" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
          <svg viewBox="0 0 96 96" aria-hidden="true">
            <circle cx="48" cy="48" r={R} />
            <circle className={part > 0 ? 'left' : 'left none'} cx="48" cy="48" r={R} strokeDasharray={ROUND} strokeDashoffset={ROUND * (1 - part)} />
          </svg>
        </div>
        <h2 role="status">{team ? 'Gathering your team’s reviews' : 'Gathering your week'}</h2>
        <p>{board ? 'Reading your board' : readingLine(progress, team)}</p>
      </div>
    </div>
  )
}

/** The minutes left, on a ring that empties. For the eye: the alert says the time itself, once. */
function Countdown({ minutes }: { minutes: number }) {
  return (
    <div className="fw-ring" aria-hidden="true">
      <svg viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={R} />
        {minutes > 0 && <circle className="left" cx="48" cy="48" r={R} strokeDasharray={ROUND} strokeDashoffset={ROUND * (1 - Math.min(1, minutes / HOUR))} />}
      </svg>
      <span><b>{minutes}</b>min</span>
    </div>
  )
}

/**
 * Flow with nothing to show: the page to come, faded, under a card that says why. While GitHub rate-limits (`until`)
 * it counts down and offers the board, as trying again would do nothing and the page loads by itself; after a failed
 * read it offers Try again.
 */
export function FlowWaiting({ until, team = false, onRetry, onClose }: { until: string | null; team?: boolean; onRetry(): void; onClose(): void }) {
  const now = useNow()
  const minutes = until === null ? 0 : Math.max(0, Math.ceil((Date.parse(until) - now.getTime()) / MINUTE))
  return (
    <div className="fw">
      <PageBehind team={team} />
      <div className="fw-card">
        {until === null ? <span className="fw-mark" aria-hidden="true"><Icon name="alert" size={16} /></span> : <Countdown minutes={minutes} />}
        <div role="alert">
          <h2>{until === null ? "Flow couldn't load" : minutes > 0 ? `Flow is back at ${clockTime(until)}` : 'Flow is back any moment'}</h2>
          <p>
            {until === null
              ? `Couldn't load ${team ? "your team's reviews" : 'your last 5 weeks'}. Your board is not affected.`
              : "GitHub limits how much Dayline can read, and that's used up for now. This page loads by itself when it can."}
          </p>
        </div>
        {until === null
          ? <button type="button" className="mt-retry" onClick={onRetry}>Try again</button>
          : <button type="button" className="mt-retry" onClick={onClose}>Back to the board</button>}
      </div>
    </div>
  )
}
