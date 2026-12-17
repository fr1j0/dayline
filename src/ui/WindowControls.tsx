import { Icon } from './Icon'

export interface WindowControlsProps {
  expanded: boolean
  pinned: boolean
  onExpand(): void
  onPin(): void
  /** The button style of the header they sit in. */
  className?: string
}

/** The dropdown's own controls: keep it open when clicking elsewhere, and grow it to the full app or back. */
export function WindowControls({ expanded, pinned, onExpand, onPin, className }: WindowControlsProps) {
  const size = expanded ? 'Collapse' : 'Expand'
  return (
    <>
      <button
        type="button" className={className} aria-label="Keep open" aria-pressed={pinned}
        title={pinned ? 'Kept open when you click elsewhere' : 'Keep open when you click elsewhere'} onClick={onPin}
      >
        <Icon name={pinned ? 'pin-fill' : 'pin'} />
      </button>
      <button type="button" className={className} aria-label={size} title={`${size} (E)`} onClick={onExpand}>
        <Icon name={expanded ? 'screen-normal' : 'screen-full'} />
      </button>
    </>
  )
}
