import { describe, expect, it } from 'vitest'
import { statusTone } from './statusTone'

describe('statusTone: one colour per status value, the same on cards, in the table and in previews', () => {
  it("takes the colour of the column the status means", () => {
    expect(statusTone('Backlog', 'next')).toBe('next')
    expect(statusTone('Ready', 'next')).toBe('next')
    expect(statusTone('In progress', 'progress')).toBe('doing')
    expect(statusTone('Shipped', 'done')).toBe('done')
  })
  it('makes any review status purple, whatever column it means', () => {
    expect(statusTone('In review', 'progress')).toBe('review')
    expect(statusTone('Needs Review', 'next')).toBe('review')
  })
})
