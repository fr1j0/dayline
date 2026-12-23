import { clockTime } from '../rules/time'
import { Icon } from './Icon'
import { useNow } from './useNow'

const MINUTE = 60_000
/** The ring is a clock's hour: GitHub's limit is by the hour, so it is never more than full. */
const HOUR = 60
const R = 44
const ROUND = 2 * Math.PI * R

/** The page to come, as plain shapes: the panels in their places, no numbers, nothing to read. */
function PageBehind() {
  const lines = <div className="fw-lines"><i /><i /><i /></div>
  const bars = <div className="fw-bars"><i /><i /><i /><i /><i /></div>
  return (
    <div className="mt-grid fw-page" aria-hidden="true">
      <div className="mt-panel mt-strip mt-wide">
        {['Throughput', 'PR cycle time', 'Review time', 'Work in progress'].map((t) => (
          <div key={t} className="mt-cell"><p>{t}</p><div className="fw-cell"><i /><i /></div></div>
        ))}
      </div>
      <div className="mt-panel mt-half">
        <p>Cycle time per merged PR</p>
        <svg className="fw-curve" viewBox="0 0 300 100" preserveAspectRatio="none">
          <path d="M0 80C40 60 60 85 100 55S170 60 200 35S270 40 300 20" />
        </svg>
      </div>
      <div className="mt-panel mt-half"><p>Open work by age</p>{bars}</div>
      <div className="mt-panel mt-wide"><p>Your open pull requests</p>{lines}</div>
      <div className="mt-panel mt-half"><p>Finished per week</p>{bars}</div>
      <div className="mt-panel mt-half"><p>Review requests to you</p>{lines}</div>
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
export function FlowWaiting({ until, what = 'your last 5 weeks', onRetry, onClose }: { until: string | null; what?: string; onRetry(): void; onClose(): void }) {
  const now = useNow()
  const minutes = until === null ? 0 : Math.max(0, Math.ceil((Date.parse(until) - now.getTime()) / MINUTE))
  return (
    <div className="fw">
      <PageBehind />
      <div className="fw-card">
        {until === null ? <span className="fw-mark" aria-hidden="true"><Icon name="alert" size={16} /></span> : <Countdown minutes={minutes} />}
        <div role="alert">
          <h2>{until === null ? "Flow couldn't load" : minutes > 0 ? `Flow is back at ${clockTime(until)}` : 'Flow is back any moment'}</h2>
          <p>
            {until === null
              ? `Couldn't load ${what}. Your board is not affected.`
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
