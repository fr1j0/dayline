import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SavedView } from '../rules/filters'
import { useViewShortcuts } from './useViewShortcuts'

// Invented views.
const v = (id: string): SavedView => ({ id, name: `View ${id}`, view: 'board', project: null, filters: [] })
const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(v)

function Host({ onApply }: { onApply(id: string): void }) {
  useViewShortcuts(seven, onApply)
  return null
}
const setup = () => { const onApply = vi.fn(); render(<Host onApply={onApply} />); return onApply }

describe('useViewShortcuts', () => {
  afterEach(cleanup)

  it('applies the views in order with ⌥1 to ⌥9, by the key\'s position whatever it types', () => {
    const onApply = setup()
    fireEvent.keyDown(document.body, { key: '¡', code: 'Digit1', altKey: true })
    expect(onApply).toHaveBeenLastCalledWith('a')
    fireEvent.keyDown(document.body, { key: '¶', code: 'Digit7', altKey: true })
    expect(onApply).toHaveBeenLastCalledWith('g')
  })

  it('does nothing past the last view', () => {
    const onApply = setup()
    fireEvent.keyDown(document.body, { key: 'ª', code: 'Digit9', altKey: true })
    expect(onApply).not.toHaveBeenCalled()
  })

  it('leaves ⌥ with ⌘, Ctrl or Shift alone', () => {
    const onApply = setup()
    for (const mod of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }]) {
      fireEvent.keyDown(document.body, { key: '1', code: 'Digit1', altKey: true, ...mod })
    }
    expect(onApply).not.toHaveBeenCalled()
  })

  it('leaves ⌥1 to ⌥9 alone while typing in a text field', () => {
    const onApply = setup()
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: '¡', code: 'Digit1', altKey: true })
    expect(onApply).not.toHaveBeenCalled()
    input.remove()
  })
})
