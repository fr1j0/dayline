import { describe, expect, it } from 'vitest'
import { isHighPriority } from './note'

describe('isHighPriority', () => {
  it.each(['Urgent', 'critical', 'Highest', 'High', 'P0', 'p0'])('%s is high', (p) => expect(isHighPriority(p)).toBe(true))
  it.each(['Medium', 'Low', 'P1', 'Higher-ish later'])('%s is not', (p) => expect(isHighPriority(p)).toBe(false))
})
