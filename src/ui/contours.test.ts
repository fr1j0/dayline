import { describe, expect, it } from 'vitest'
import { contours } from './contours'

/** The area an outline encloses. */
const area = (o: [number, number][]) => Math.abs(o.reduce((sum, [x, y], i) => { const [nx, ny] = o[(i + 1) % o.length]; return sum + x * ny - nx * y }, 0) / 2)
const field = (cols: number, rows: number, at: (x: number, y: number) => number) =>
  Array.from({ length: cols * rows }, (_, i) => at(i % cols, Math.floor(i / cols)))

describe('contours', () => {
  it('outlines a round hill where it crosses the level', () => {
    // A cone 10 high at (20, 20): at 5 it is a circle of radius 5.
    const lines = contours(field(41, 41, (x, y) => 10 - Math.hypot(x - 20, y - 20)), 41, 41, 5)
    expect(lines).toHaveLength(1)
    for (const [x, y] of lines[0]) expect(Math.hypot(x - 20, y - 20)).toBeCloseTo(5, 0)
    expect(area(lines[0])).toBeCloseTo(Math.PI * 25, -1)
  })

  it('outlines a hole on its own, and separate hills apart', () => {
    const ring = contours(field(41, 41, (x, y) => 5 - Math.abs(Math.hypot(x - 20, y - 20) - 10)), 41, 41, 2)
    expect(ring.map(area).sort((a, b) => a - b).map(Math.round).every((a, i) => Math.abs(a - Math.PI * (i === 0 ? 49 : 169)) < 6)).toBe(true)
    expect(contours(field(30, 10, (x, y) => (y === 5 && (x === 5 || x === 20) ? 1 : 0)), 30, 10, 0.5)).toHaveLength(2)
  })

  it('closes a shape along the edge it runs into', () => {
    const [whole, ...rest] = contours(field(5, 4, () => 1), 5, 4, 0.5)
    expect(rest).toEqual([])
    expect(area(whole)).toBe(12)
  })

  it('tells the saddle apart by its middle, never leaving an outline open', () => {
    expect(contours([1, 0, 0, 1], 2, 2, 0.4)).toHaveLength(1)
    expect(contours([1, 0, 0, 1], 2, 2, 0.6)).toHaveLength(2)
    expect(contours([0, 1, 1, 0], 2, 2, 0.4)).toHaveLength(1)
    expect(contours([0, 1, 1, 0], 2, 2, 0.6)).toHaveLength(2)
  })

  it('has nothing to outline below the level', () => {
    expect(contours([0, 0, 0, 0], 2, 2, 0.5)).toEqual([])
  })
})
