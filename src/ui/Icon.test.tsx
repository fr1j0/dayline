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

  it('draws Refresh as one clockwise arc with an arrowhead, stroked like an Octicon: 1.5 wide, round caps', () => {
    const { container } = render(<Icon name="refresh" />)
    const paths = [...container.querySelectorAll('svg path')]
    expect(paths.map((p) => p.getAttribute('d'))).toEqual(['M13.25 8a5.25 5.25 0 1 1-1.54-3.71', 'M13.5 2.25v3.25h-3.25'])
    for (const p of paths) {
      expect(p).toHaveAttribute('fill', 'none')
      expect(p).toHaveAttribute('stroke', 'currentColor')
      expect(p).toHaveAttribute('stroke-width', '1.5')
      expect(p).toHaveAttribute('stroke-linecap', 'round')
    }
  })
})
