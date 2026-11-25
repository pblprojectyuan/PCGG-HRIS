// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { downloadFilename, saveBlob } from './download'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:sample'), revokeObjectURL: vi.fn() })
})
afterEach(() => {
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test.each([
  ['C:\\fakepath\\Evidence.PDF', 'Evidence.PDF'],
  ['/tmp/report.csv', 'report.csv'],
  ['re\u0301sume\u0301.pdf', 'r\u00e9sum\u00e9.pdf'],
  ['CON.pdf', '_CON.pdf'],
  ['aux', '_aux'],
  ['name?:*".txt. ', 'name____.txt'],
  ['bad\r\nfile.pdf', 'bad__file.pdf'],
  ['', 'download'],
  ['..', 'download'],
])('portable download name %j becomes %j', (input, expected) => {
  expect(downloadFilename(input)).toBe(expected)
})

test('attaches the download anchor and delays URL cleanup for mobile/Safari', () => {
  const blob = new Blob(['sample'], { type: 'application/pdf' })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    expect(document.body.contains(this)).toBe(true)
    expect(this.download).toBe('sample.pdf')
    expect(this.href).toBe('blob:sample')
  })
  saveBlob(blob, 'sample.pdf')
  expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
  expect(click).toHaveBeenCalledTimes(1)
  expect(document.querySelector('a')).toBeNull()
  expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  vi.advanceTimersByTime(60_000)
  expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:sample')
})

test('cleans up and surfaces browser download failures', () => {
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { throw new Error('Download unavailable') })
  expect(() => saveBlob(new Blob(), 'test.pdf')).toThrow('Download unavailable')
  expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:sample')
  expect(document.querySelector('a')).toBeNull()
  expect(vi.getTimerCount()).toBe(0)
})
