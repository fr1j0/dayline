import { useEffect, useRef, useState, type ReactNode } from 'react'

/** How long a fold takes: theme.css's --fold-ms holds the same number, and a test keeps them equal. */
export const FOLD_MS = 200
/** Folded content stays mounted this long, the fold plus a little, so it is never cut off mid-close. */
export const CLOSE_MS = FOLD_MS + 40

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** True while open, and for the close animation after; at once false under reduced motion. */
function useClosing(open: boolean): boolean {
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open) { setMounted(true); return }
    if (reducedMotion()) { setMounted(false); return }
    const t = setTimeout(() => setMounted(false), CLOSE_MS)
    return () => clearTimeout(t)
  }, [open])
  return open || mounted
}

/**
 * Content that folds: its height eases between nothing and its own (a grid row going 0fr to 1fr) while the
 * wrapper fades, so whatever is below slides. Folded, the wrapper is inert, so nothing inside takes focus or
 * reaches the accessibility tree; the content stays mounted while it closes, then goes. The trigger keeps
 * its own aria-expanded. Under reduced motion it snaps.
 */
export function Collapse({ open, children, className, id }: {
  open: boolean; children: ReactNode; className?: string; id?: string
}) {
  const mounted = useClosing(open)
  const classes = ['collapse', open && 'open', className].filter(Boolean).join(' ')
  return (
    <div className={classes} inert={!open} id={id}>
      <div className="collapse-in">{(open || mounted) && children}</div>
    </div>
  )
}

/**
 * Table rows that fold: a table row cannot be a grid, so each cell holds its own Collapse (`render` gets
 * whether they are open, and whether they should grow in: a row added by a fold, not by the first render,
 * starts from nothing via CSS @starting-style). The rows stay while they close, then go.
 */
export function FoldRows({ open, render }: { open: boolean; render(open: boolean, enter: boolean): ReactNode }) {
  const present = useClosing(open)
  const toggled = useRef(false)
  const was = useRef(open)
  if (was.current !== open) { toggled.current = true; was.current = open }
  return present ? <>{render(open, toggled.current)}</> : null
}
