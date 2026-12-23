import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { clearReadProgress, setReadProgress, useReadProgress } from './readProgress'

const half = { part: .5, waiting: [], found: 4 }
beforeEach(() => { act(clearReadProgress) })

it('gives each read its own progress, to a page opened midway too', () => {
  act(() => setReadProgress('acme/app', half))
  expect(renderHook(() => useReadProgress('acme/app')).result.current).toEqual(half)
  const other = renderHook(() => useReadProgress('acme/api'))
  expect(other.result.current).toBeNull()
  act(() => setReadProgress('acme/api', half))
  expect(other.result.current).toEqual(half)
})

it('forgets it when a read starts over and on sign-out', () => {
  act(() => setReadProgress('acme/app', half))
  const { result } = renderHook(() => useReadProgress('acme/app'))
  act(() => setReadProgress('acme/app', null))
  expect(result.current).toBeNull()
  act(() => setReadProgress('acme/app', half))
  act(clearReadProgress)
  expect(result.current).toBeNull()
})
