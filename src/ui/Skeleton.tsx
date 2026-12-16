/**
 * Loading stand-ins shaped like the real cards, with a slow, low-contrast shimmer (CSS .sk-card). They say
 * nothing themselves: the one status, "Loading your work", speaks for them.
 */

const LANES = [
  { tone: 'next', name: 'Next', cards: 3 },
  { tone: 'doing', name: 'In progress', cards: 2 },
  { tone: 'done', name: 'Done', cards: 2 },
] as const

/** A medium card's shape: two title lines, then the meta line (project mark and name, an avatar). */
function MediumBone({ wide }: { wide: boolean }) {
  return (
    <div className="sk-card md">
      <i className="sk-line" style={{ width: '92%' }} />
      <i className="sk-line" style={{ width: wide ? '64%' : '48%' }} />
      <span className="sk-meta"><i className="sk-mark" /><i className="sk-line sk-short" /><i className="sk-av" /></span>
    </div>
  )
}

/** The board while the first load is on its way: three tinted columns of medium-card bones. */
export function SkeletonBoard() {
  return (
    <div className="board size-medium sk-board" role="status" aria-label="Loading your work">
      {LANES.map((lane) => (
        <div key={lane.tone} className={`col ${lane.tone}`} aria-hidden="true">
          <div className="ch"><span className="cn">{lane.name}</span></div>
          <div className="col-list">
            {Array.from({ length: lane.cards }, (_, i) => <MediumBone key={i} wide={i % 2 === 0} />)}
          </div>
        </div>
      ))}
    </div>
  )
}
