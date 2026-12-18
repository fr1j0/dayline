import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TIP_DELAY, Tooltips } from './Tooltips'

function Toggle() {
  const [on, setOn] = useState(false)
  return <button type="button" title={on ? 'Show every card evenly' : 'Highlight what needs you'} onClick={() => setOn(!on)}>2</button>
}

function setup() {
  render(
    <>
      <button type="button" title="Refresh (⌘R)"><span>icon</span></button>
      <Toggle />
      <p>plain</p>
      <Tooltips />
    </>,
  )
}
const tip = () => document.querySelector('.tip')
const rest = () => act(() => { vi.advanceTimersByTime(TIP_DELAY) })

describe('Tooltips', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('shows Dayline\'s own hint after a short rest, and holds the title aside so the system shows none', () => {
    setup()
    const button = screen.getByRole('button', { name: 'icon' })
    fireEvent.mouseOver(button.querySelector('span')!)
    expect(button).not.toHaveAttribute('title')
    expect(tip()).toBeNull()
    rest()
    expect(tip()).toHaveTextContent('Refresh (⌘R)')
    expect(tip()).toHaveAttribute('role', 'tooltip')
  })

  it('stays while the pointer moves inside the element, and gives the title back when it leaves', () => {
    setup()
    const button = screen.getByRole('button', { name: 'icon' })
    fireEvent.mouseOver(button)
    rest()
    fireEvent.mouseOut(button, { relatedTarget: button.querySelector('span') })
    fireEvent.mouseOver(button.querySelector('span')!)
    expect(tip()).toHaveTextContent('Refresh (⌘R)')
    fireEvent.mouseOut(button, { relatedTarget: screen.getByText('plain') })
    expect(tip()).toBeNull()
    expect(button).toHaveAttribute('title', 'Refresh (⌘R)')
  })

  it('shows nothing when the pointer leaves before the rest is over', () => {
    setup()
    const button = screen.getByRole('button', { name: 'icon' })
    fireEvent.mouseOver(button)
    fireEvent.mouseOut(button, { relatedTarget: screen.getByText('plain') })
    rest()
    expect(tip()).toBeNull()
  })

  it('hides on a press, a key or a scroll', () => {
    setup()
    const button = screen.getByRole('button', { name: 'icon' })
    for (const end of [() => fireEvent.mouseDown(button), () => fireEvent.keyDown(document, { key: 'a' }), () => fireEvent.scroll(document)]) {
      fireEvent.mouseOut(button, { relatedTarget: screen.getByText('plain') })
      fireEvent.mouseOver(button)
      rest()
      expect(tip()).not.toBeNull()
      end()
      expect(tip()).toBeNull()
    }
  })

  it('takes a title React changes under the pointer, and gives the new one back on leaving', async () => {
    setup()
    const button = screen.getByRole('button', { name: '2' })
    fireEvent.mouseOver(button)
    fireEvent.click(button)
    await act(async () => { await Promise.resolve() })
    expect(button).not.toHaveAttribute('title')
    fireEvent.mouseOut(button, { relatedTarget: screen.getByText('plain') })
    expect(button).toHaveAttribute('title', 'Show every card evenly')
  })
})
