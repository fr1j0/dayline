/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { CLOSE_MS, Collapse, FOLD_MS } from './Collapse'

const css = readFileSync(join(__dirname, 'theme.css'), 'utf8')
const reduced = (on: boolean) =>
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))

function Fold({ start = true }: { start?: boolean }) {
  const [open, setOpen] = useState(start)
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Toggle</button>
      <Collapse open={open}><button type="button">Inside</button></Collapse>
    </>
  )
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('Collapse', () => {
  it('opens and folds with aria-expanded on the trigger and inert on the folded wrapper', () => {
    reduced(false)
    const { container } = render(<Fold />)
    const wrap = container.querySelector('.collapse')!
    expect(wrap).toHaveClass('open')
    expect(wrap).not.toHaveAttribute('inert')
    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }))
    expect(screen.getByRole('button', { name: 'Toggle' })).toHaveAttribute('aria-expanded', 'false')
    expect(wrap).not.toHaveClass('open')
    expect(wrap).toHaveAttribute('inert')
    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }))
    expect(wrap).toHaveClass('open')
    expect(wrap).not.toHaveAttribute('inert')
  })

  it('keeps the content mounted while it closes, then removes it', () => {
    reduced(false)
    vi.useFakeTimers()
    const { container } = render(<Fold />)
    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }))
    // Still there, inert, during the 200ms close.
    expect(container.querySelector('.collapse-in button')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(260) })
    expect(container.querySelector('.collapse-in button')).toBeNull()
  })

  it('removes it at once under reduced motion', () => {
    reduced(true)
    const { container } = render(<Fold />)
    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }))
    expect(container.querySelector('.collapse-in button')).toBeNull()
  })

  it('starts folded with nothing inside to focus', () => {
    reduced(false)
    const { container } = render(<Fold start={false} />)
    expect(container.querySelector('.collapse')).toHaveAttribute('inert')
    expect(container.querySelector('.collapse-in button')).toBeNull()
  })

  it('animates rows from 0fr to 1fr over --fold-ms, fading the wrapper, and snaps under reduced motion', () => {
    expect(css).toMatch(/\.collapse \{[^}]*display: grid;[^}]*grid-template-rows: 0fr/)
    expect(css).toMatch(/\.collapse \{[^}]*transition:[^}]*grid-template-rows var\(--fold-ms\) var\(--ease\)/)
    expect(css).toMatch(/\.collapse \{[^}]*opacity: 0/)
    expect(css).toMatch(/\.collapse\.open \{[^}]*grid-template-rows: 1fr;[^}]*opacity: 1/)
    expect(css).toMatch(/\.collapse-in \{[^}]*min-height: 0;[^}]*overflow: hidden/)
    // Folds snap under reduced motion through the global guard (theme.motion.test.ts checks it).
    const media = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?\})\s*\}/g)].map((m) => m[1]).join('\n')
    expect(media).toMatch(/\*, \*::before, \*::after \{[^}]*transition: none !important/)
  })

  it('turns the chevron a quarter left when folded, with the same timing', () => {
    expect(css).toMatch(/\.chev \{[^}]*transition: transform var\(--fold-ms\) var\(--ease\)/)
    expect(css).toMatch(/\[aria-expanded=false\] \.chev \{[^}]*transform: rotate\(-90deg\)/)
  })
})

describe('the fold duration', () => {
  it('is one number: theme.css --fold-ms is --t-med, which is FOLD_MS; every fold transition uses it, and the close outlasts it', () => {
    const theme = css
    expect(theme).toMatch(/--fold-ms:\s*var\(--t-med\);/)
    expect(theme).toMatch(new RegExp(`--t-med:\\s*${FOLD_MS}ms;`))
    const collapse = /\.collapse \{([^}]*)\}/.exec(theme)![1]
    expect(collapse.match(/var\(--fold-ms\)/g)).toHaveLength(2)
    expect(collapse).not.toMatch(/\d+ms/)
    expect(CLOSE_MS).toBeGreaterThan(FOLD_MS)
  })
})
