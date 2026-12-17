import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { WindowControls } from './WindowControls'

const icon = (button: HTMLElement) => button.querySelector('svg')!.innerHTML

describe('WindowControls', () => {
  it('expands from the collapsed dropdown, with a full-screen icon', () => {
    const onExpand = vi.fn()
    render(<WindowControls expanded={false} pinned={false} onExpand={onExpand} onPin={() => {}} />)
    const button = screen.getByRole('button', { name: 'Expand' })
    expect(button).toHaveAttribute('title', 'Expand (E)')
    fireEvent.click(button)
    expect(onExpand).toHaveBeenCalled()
  })

  it('collapses from the expanded dropdown, with a different icon', () => {
    const { rerender } = render(<WindowControls expanded={false} pinned={false} onExpand={() => {}} onPin={() => {}} />)
    const full = icon(screen.getByRole('button', { name: 'Expand' }))
    rerender(<WindowControls expanded pinned={false} onExpand={() => {}} onPin={() => {}} />)
    expect(icon(screen.getByRole('button', { name: 'Collapse' }))).not.toBe(full)
  })

  it('pins as a toggle button that shows its state', () => {
    const onPin = vi.fn()
    const { rerender } = render(<WindowControls expanded={false} pinned={false} onExpand={() => {}} onPin={onPin} />)
    const pin = screen.getByRole('button', { name: 'Keep open' })
    expect(pin).toHaveAttribute('aria-pressed', 'false')
    const off = icon(pin)
    fireEvent.click(pin)
    expect(onPin).toHaveBeenCalled()
    rerender(<WindowControls expanded={false} pinned onExpand={() => {}} onPin={onPin} />)
    expect(screen.getByRole('button', { name: 'Keep open' })).toHaveAttribute('aria-pressed', 'true')
    expect(icon(screen.getByRole('button', { name: 'Keep open' }))).not.toBe(off)
  })
})
