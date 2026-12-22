import type { UpdatesControl } from '../state/useUpdates'
import { Icon } from './Icon'

/** Bytes as megabytes (1024²), one decimal: "4.1". */
export const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)

/**
 * The update panel, opened from the footer's Update pill: the version and what's new, then Later or Install and
 * restart. While it downloads, how much and Cancel; if it fails, that Dayline is unchanged and Try again. Installed but
 * not restarted, it asks to quit and reopen.
 */
export function UpdatePanel({ updates, onClose }: { updates: UpdatesControl; onClose(): void }) {
  const { offer, phase, progress } = updates
  if (!offer) return null
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : undefined
  return (
    <div className="menu-update">
      <h2 className="menu-h">Dayline {offer.version}</h2>
      <p className="up-have">you have {offer.current}</p>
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
          {offer.notes.length > 0 && (
            <>
              <h3 className="up-h">What's new</h3>
              <ul className="up-notes">{offer.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </>
          )}
          <div className="up-acts">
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
