import type { ReactNode } from 'react'

/**
 * Text that changes on its own (a state, a timer) without pushing its neighbours: every value it can take sits
 * hidden in one grid cell, so the box is always as wide as the widest, and the shown one is aligned inside it.
 * Pure CSS, so it holds through a late font load. Nothing moves unless the user moved it.
 */
export function StableText({ values, align = 'start', className, children }: {
  /** Every value the text can take; the box reserves the widest. */
  values: ReactNode[]
  /** Where the shown value sits in the reserved box. */
  align?: 'start' | 'end'
  className?: string
  children: ReactNode
}) {
  return (
    <span className={['stable', align === 'end' && 'end', className].filter(Boolean).join(' ')}>
      {values.map((v, i) => <span key={i} className="stable-v" aria-hidden="true">{v}</span>)}
      <span className="stable-shown">{children}</span>
    </span>
  )
}
