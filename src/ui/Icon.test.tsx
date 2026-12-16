import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import octicons from '@primer/octicons'
import { Icon } from './Icon'

describe('Icon', () => {
  it('renders the Octicon path as a hidden inline svg', () => {
    const { container } = render(<Icon name="bug" />)
    const svg = container.querySelector('svg')!
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    const d = /d="([^"]+)"/.exec(octicons.bug.heights[16]!.path)![1]
    expect(svg.querySelector('path')!.getAttribute('d')).toBe(d)
  })

  it('scales the 16 px drawing to the requested size', () => {
    const { container } = render(<Icon name="check" size={12} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('12')
    expect(svg.getAttribute('viewBox')).toBe('0 0 16 16')
  })
})
