import { describe, expect, it } from 'vitest'
import { DEFAULT_EXPANDED, expandedRequest, knownExpandedSize, MAX_EXPANDED, MIN_EXPANDED } from './windowSize'

describe('the remembered expanded size', () => {
  it('keeps a stored size, rounded to whole points', () => {
    expect(knownExpandedSize({ w: 1240.4, h: 810.6 })).toEqual({ w: 1240, h: 811 })
  })

  it('raises a stored size below the minimum to it', () => {
    expect(MIN_EXPANDED).toEqual({ w: 820, h: 520 })
    expect(knownExpandedSize({ w: 600, h: 300 })).toEqual({ w: 820, h: 520 })
    expect(knownExpandedSize({ w: 900, h: 100 })).toEqual({ w: 900, h: 520 })
  })

  it('caps a stored size at 10000 points, larger than any screen', () => {
    expect(MAX_EXPANDED).toBe(10000)
    expect(knownExpandedSize({ w: 1e9, h: 20000 })).toEqual({ w: 10000, h: 10000 })
  })

  it('reads anything that is not two positive finite numbers as none', () => {
    for (const bad of [undefined, null, 'big', [1100, 720], { w: 1100 }, { w: '1100', h: 720 },
      { w: Number.NaN, h: 720 }, { w: Infinity, h: 720 }, { w: 0, h: 720 }, { w: -5, h: 720 }]) {
      expect(knownExpandedSize(bad)).toBeNull()
    }
  })

  it('asks for the remembered size when there is one, else the default full app', () => {
    expect(DEFAULT_EXPANDED).toEqual({ w: 1100, h: 720 })
    expect(expandedRequest(null)).toEqual({ width: 1100, height: 720 })
    expect(expandedRequest({ w: 1300, h: 860 })).toEqual({ width: 1300, height: 860 })
  })
})
