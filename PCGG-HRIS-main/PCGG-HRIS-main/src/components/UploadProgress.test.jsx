// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import UploadProgress, { formatBytes, useUploadProgress } from './UploadProgress'

const { apiUpload } = vi.hoisted(() => ({ apiUpload: vi.fn() }))
vi.mock('../utils/api', () => ({ apiUpload }))

afterEach(() => { cleanup(); vi.clearAllMocks() })

const file = (name, size) => new File([new Uint8Array(size)], name)

test('formats sizes the way the progress line reads them', () => {
  expect(formatBytes(0)).toBe('0 B')
  expect(formatBytes(2048)).toBe('2 KB')
  expect(formatBytes(0.2 * 1024 * 1024)).toBe('0.2 MB')
})

test('shows bytes sent over total and a matching progress bar while uploading', () => {
  const MB = 1024 * 1024
  render(<UploadProgress file={file('memo.pdf', 0.2 * MB)} status="uploading" loaded={0.1 * MB} total={0.2 * MB} />)
  expect(screen.getByText('0.1 MB / 0.2 MB · 50%')).toBeTruthy()
  const bar = screen.getByRole('progressbar', { name: 'Upload progress for memo.pdf' })
  expect(bar.getAttribute('aria-valuenow')).toBe('50')
  expect(bar.firstChild.style.transform).toBe('scaleX(0.5)')
  expect(screen.getByRole('status').textContent).toBe('Uploading memo.pdf')
})

test('a ready file waits at zero and can be removed; a finished one shows Uploaded', () => {
  const onRemove = vi.fn()
  const { rerender } = render(<UploadProgress file={file('grades.csv', 2048)} onRemove={onRemove} />)
  expect(screen.getByText('0 B / 2 KB · Ready to upload')).toBeTruthy()
  screen.getByRole('button', { name: 'Remove grades.csv' }).click()
  expect(onRemove).toHaveBeenCalled()
  rerender(<UploadProgress file={file('grades.csv', 2048)} status="done" />)
  expect(screen.getByText('2 KB / 2 KB · Uploaded')).toBeTruthy()
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
})

test('the hook follows reported progress and settles on done or error', async () => {
  let report
  let finish
  apiUpload.mockImplementation((url, body, { onProgress }) => {
    report = onProgress
    return new Promise(resolve => { finish = resolve })
  })
  const { result } = renderHook(() => useUploadProgress())
  act(() => result.current.attach(file('id.png', 1000)))
  expect(result.current.status).toBe('ready')

  let pending
  act(() => { pending = result.current.upload('/documents/upload', new FormData()) })
  act(() => report({ loaded: 400, total: 1000 }))
  expect(result.current).toMatchObject({ status: 'uploading', loaded: 400, total: 1000 })
  await act(async () => { finish({ id: 1 }); await pending })
  expect(result.current.status).toBe('done')

  apiUpload.mockRejectedValueOnce(new Error('Too large'))
  await act(async () => { await expect(result.current.upload('/x', new FormData())).rejects.toThrow('Too large') })
  expect(result.current.status).toBe('error')
})
