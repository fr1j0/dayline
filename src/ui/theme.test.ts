import { describe, it, expect } from 'vitest'
import { nextTheme } from './theme'

describe('nextTheme', () => {
  it('cycles System, Daylight, Night shift and back', () => {
    expect(nextTheme('system')).toBe('light')
    expect(nextTheme('light')).toBe('dark')
    expect(nextTheme('dark')).toBe('system')
  })
})
