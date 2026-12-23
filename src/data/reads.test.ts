import { expect, it } from 'vitest'
import { tracker, type ReadProgress } from './reads'

it('counts answers against what is asked, and a further page as one more to come, so it only ever goes up', () => {
  const said: ReadProgress[] = []
  const landed = tracker(['merged', 'reviews'], (p) => said.push(p))
  landed('merged')(50, true)
  landed('reviews')(3, false)
  landed('merged')(20, false)
  expect(said).toEqual([
    { part: 1 / 3, waiting: ['merged', 'reviews'], found: 50 }, { part: 2 / 3, waiting: ['merged'], found: 53 }, { part: 1, waiting: [], found: 73 },
  ])
})

it('waits for each of several searches of one kind', () => {
  const said: ReadProgress[] = []
  const landed = tracker(['merged', 'merged'], (p) => said.push(p))
  landed('merged')(1, false)
  expect(said[0].waiting).toEqual(['merged'])
})
