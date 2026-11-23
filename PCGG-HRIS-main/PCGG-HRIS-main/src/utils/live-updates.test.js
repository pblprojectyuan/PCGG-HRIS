// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { startLiveUpdates } from './live-updates'
import { isLiveRefreshConnected, LIVE_REFRESH_EVENT, RECONNECTED_EVENT } from './live-refresh-events'

afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('marks the stream unavailable when heartbeats stop', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sessionStorage.setItem('hris_token', 'test-token')
  vi.stubGlobal('fetch', vi.fn((url, options) => Promise.resolve({
    ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream' }),
    body: { getReader: () => ({
      read: () => new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      }),
    }) },
  })))
  const status = vi.fn()
  const stop = startLiveUpdates(status)
  await vi.advanceTimersByTimeAsync(0)
  expect(status).toHaveBeenCalledWith('connected')
  await vi.advanceTimersByTimeAsync(30000)
  expect(status).toHaveBeenCalledWith('disconnected')
  expect(isLiveRefreshConnected()).toBe(false)
  stop()
})

test('dispatches scoped stream frames, reports disconnection and stops cleanly', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  sessionStorage.setItem('hris_token', 'test-token')
  let next
  const reader = { read: vi.fn(() => new Promise((resolve, reject) => { next = { resolve, reject } })) }
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream' }),
    body: { getReader: () => reader },
  })
  vi.stubGlobal('fetch', fetchMock)
  const status = vi.fn()
  const received = vi.fn()
  window.addEventListener(LIVE_REFRESH_EVENT, received)
  const stop = startLiveUpdates(status)
  await vi.waitFor(() => expect(status).toHaveBeenCalledWith('connected'))
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer test-token')
  expect(received.mock.calls[0][0].detail).toBe('*')
  next.resolve({ value: new TextEncoder().encode('data: dtr\n\n'), done: false })
  await vi.waitFor(() => expect(received.mock.calls[1][0].detail).toBe('dtr'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  next.reject(new Error('offline'))
  await vi.waitFor(() => expect(status).toHaveBeenCalledWith('disconnected'))
  expect(isLiveRefreshConnected()).toBe(false)
  stop()
  window.removeEventListener(LIVE_REFRESH_EVENT, received)
})

test('signals recovery only after an unavailable connection succeeds', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sessionStorage.setItem('hris_token', 'test-token')
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockImplementation((url, options) => Promise.resolve({
      ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream' }),
      body: { getReader: () => ({
        read: () => new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
        }),
      }) },
    }))
  vi.stubGlobal('fetch', fetchMock)
  const recovered = vi.fn()
  window.addEventListener(RECONNECTED_EVENT, recovered)
  const stop = startLiveUpdates(vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  expect(recovered).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(recovered).toHaveBeenCalledTimes(1)
  stop()
  window.removeEventListener(RECONNECTED_EVENT, recovered)
})
