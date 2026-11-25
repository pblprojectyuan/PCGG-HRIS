// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import useVisibleRefresh from './useVisibleRefresh'
import { publishLiveRefresh, setLiveRefreshConnected } from '../utils/live-refresh-events'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  setLiveRefreshConnected(false)
})

test('refreshes for relevant push events and repeats once if a change arrives during a load', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  let finish
  const refresh = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const { unmount } = renderHook(() => useVisibleRefresh(refresh, 10000, ['dtr']))
  setLiveRefreshConnected(true)
  await act(async () => { publishLiveRefresh('saln') })
  expect(refresh).not.toHaveBeenCalled()
  await act(async () => { publishLiveRefresh('dtr'); publishLiveRefresh('dtr') })
  expect(refresh).toHaveBeenCalledTimes(1)
  await act(async () => { finish() })
  expect(refresh).toHaveBeenCalledTimes(2)
  await act(async () => { finish() })
  unmount()
})

test('refreshes only while visible, avoids overlapping requests, and stops on unmount', async () => {
  vi.useFakeTimers()
  let visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  let finish
  const refresh = vi.fn(() => new Promise(resolve => { finish = resolve }))
  const { unmount } = renderHook(() => useVisibleRefresh(refresh))

  await act(async () => { vi.advanceTimersByTime(10000) })
  expect(refresh).toHaveBeenCalledTimes(1)
  await act(async () => { vi.advanceTimersByTime(20000) })
  expect(refresh).toHaveBeenCalledTimes(1)
  await act(async () => { finish() })

  visibility = 'hidden'
  await act(async () => { vi.advanceTimersByTime(10000) })
  expect(refresh).toHaveBeenCalledTimes(1)
  visibility = 'visible'
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(refresh).toHaveBeenCalledTimes(2)
  await act(async () => { finish() })
  unmount()
  await act(async () => { vi.advanceTimersByTime(10000) })
  expect(refresh).toHaveBeenCalledTimes(2)
})
