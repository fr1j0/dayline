import type { UpdatesControl } from '../state/useUpdates'
import type { NoteKind, UpdateNote } from '../rules/updates'
import { Icon } from './Icon'
import { useScrollFade } from './useScrollFade'

/** Bytes as megabytes (1024²), one decimal: "4.1". */
export const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)

/** A diff's marks, in the order the groups show. */
const MARKS: [NoteKind, string][] = [['New', '+'], ['Improved', '~'], ['Fixed', '✓']]

/** What's new, grouped by kind. The list alone scrolls, each group's name staying in view while its notes pass. */
function Notes({ notes }: { notes: UpdateNote[] }) {
  const fade = useScrollFade<HTMLDivElement>()
  return (
    <div className="up-notes" ref={fade} role="region" aria-label="What's new" tabIndex={0}>
      {MARKS.map(([kind, mark]) => {
        const own = notes.filter((n) => n.kind === kind)
        return own.length > 0 && (
          <section key={kind} className={`up-${kind.toLowerCase()}`}>
            <h3 className="up-h">{kind}</h3>
            <ul aria-label={kind}>
              {own.map((n, i) => (
                <li key={i} data-mark={mark}>
                  <span className="up-t">{n.title}</span>
                  {n.detail && <span className="up-d">{n.detail}</span>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

/**
 * The update panel, opened from the footer's Update pill: the version and what's new, then Later or Install and
 * restart. While it downloads, how much and Cancel; if it fails, that Dayline is unchanged and Try again. Installed but
 * not restarted, it asks to quit and reopen.
 */
export function UpdatePanel({ updates, onClose, onOpen }: {
  updates: UpdatesControl; onClose(): void; onOpen?(url: string): void
}) {
  const { offer, phase, progress } = updates
  if (!offer) return null
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : undefined
  const release = `https://github.com/fr1j0/dayline/releases/tag/v${offer.version}`
  return (
    <div className="menu-update">
      <div className="up-head">
        <h2 className="up-v">Dayline {offer.version}</h2>
        <p className="up-have">you have {offer.current}</p>
      </div>
      {phase === 'installing' ? (
        <div className="up-body"><p className="up-note" role="status">Installing. Dayline restarts in a moment.</p></div>
      ) : phase === 'installed' ? (
        <div className="up-body">
          <p className="up-note" role="alert">Dayline {offer.version} is installed. Quit and reopen Dayline to use it.</p>
        </div>
      ) : phase === 'downloading' ? (
        <div className="up-body">
          <div
            className="up-bar" role="progressbar" aria-label="Downloading the update"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
          >
            <span style={{ width: `${percent ?? 0}%` }} />
          </div>
          <p className="up-size">
            {progress.total ? `${megabytes(progress.done)} of ${megabytes(progress.total)} MB` : `${megabytes(progress.done)} MB`}
          </p>
          <p className="up-note">Dayline restarts on its own when it's done. Your board and settings stay as they are.</p>
          <div className="up-acts">
            <button type="button" className="bt" onClick={updates.cancel}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="up-body">
          {phase === 'failed' && (
            <p className="up-err" role="alert"><Icon name="alert" />The update couldn't be installed. Dayline is unchanged.</p>
          )}
          {offer.notes.length > 0 && <Notes notes={offer.notes} />}
          <div className="up-acts">
            <a className="up-rel" href={release} onClick={(e) => { e.preventDefault(); onOpen?.(release) }}>Release on GitHub</a>
            <button type="button" className="bt" onClick={() => { updates.later(); onClose() }}>Later</button>
            <button type="button" className="bt primary" onClick={updates.install}>
              {phase === 'failed' ? 'Try again' : 'Install and restart'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
