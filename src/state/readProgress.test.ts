import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { setReadProgress, useReadProgress } from './readProgress'

const half = { part: .5, waiting: [] }
beforeEach(() => { act(() => setReadProgress(null)) })

it('tells a page opened midway too, and follows', () => {
  act(() => setReadProgress(half))
  const { result } = renderHook(() => useReadProgress())
  expect(result.current).toEqual(half)
  act(() => setReadProgress({ part: 1, waiting: [] }))
  expect(result.current?.part).toBe(1)
})

it('forgets it when the read starts over', () => {
  act(() => setReadProgress(half))
  const { result } = renderHook(() => useReadProgress())
  act(() => setReadProgress(null))
  expect(result.current).toBeNull()
})
