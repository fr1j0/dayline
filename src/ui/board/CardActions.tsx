import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'

/**
 * A card's two quiet actions, shown while the pointer is on the card: open it on GitHub, the one way out of the app,
 * and copy its link, which says "Copied" for a moment. Neither click reaches the card itself. On the board they are in
 * the Tab order (shown while focus is inside the card), as a click on the card opens nothing; in the dropdown they are
 * not, as the card's own preview holds the same two buttons.
 */
export function CardActions({ url, onOpen, className = '', focusable = false }: {
  url: string; onOpen(url: string): void; className?: string; focusable?: boolean
}) {
  const tab = focusable ? undefined : -1
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1200)
    }, () => {})
  }
  return (
    <span className={`ca ${className}`.trim()} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="ca-b" tabIndex={tab} aria-label="Open on GitHub" data-tip="Open on GitHub" onClick={() => onOpen(url)}>
        <Icon name="mark-github" size={12} />
      </button>
      <button
        type="button" className="ca-b" tabIndex={tab} aria-label={copied ? 'Link copied' : 'Copy link'}
        data-tip={copied ? 'Copied' : 'Copy link'} onClick={copy}
      >
        <Icon name={copied ? 'check' : 'copy'} size={12} />
      </button>
    </span>
  )
}
