// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AnnouncementBoard from './pages/communications/AnnouncementBoard'
import DTRCorrection from './pages/attendance/DTRCorrection'
import { apiGet } from './utils/api'

const { showError } = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('./utils/api', () => ({
  apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), apiDelete: vi.fn(), api: vi.fn(), apiBlob: vi.fn(),
}))
vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({ user: { emp_id: 'SAMPLE-001' }, isHR: () => true, isSupervisor: () => false }),
}))
vi.mock('./components/PageGuide', () => ({ default: () => null }))
vi.mock('./components/AppModals', () => ({
  useModal: () => ({ modal: null, showError, showConfirm: vi.fn() }),
}))
beforeEach(() => {
  vi.resetAllMocks()
  apiGet.mockImplementation(async url => url.startsWith('/attendance?')
    ? [{ id: 1, date: '2026-01-05', time_in: '08:00:00', time_out: '17:00:00', status: 'Present' }]
    : [])
})
afterEach(cleanup)

async function picker(kind) {
  render(kind === 'announcement' ? <AnnouncementBoard /> : <DTRCorrection />)
  fireEvent.click(await screen.findByRole('button', { name: kind === 'announcement' ? '+ New Communication' : '+ File DTR Correction' }))
  if (kind === 'dtr') {
    fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-01-05' } })
    await waitFor(() => expect(document.querySelector('input[type="file"]')).not.toBeNull())
  }
  return document.querySelector('input[type="file"]')
}

test.each([
  ['announcement', ''], ['announcement', 'application/octet-stream'], ['announcement', 'text/plain'],
  ['dtr', ''], ['dtr', 'application/octet-stream'], ['dtr', 'text/plain'],
])('%s accepts supported uppercase extension despite browser MIME %j', async (kind, type) => {
  const input = await picker(kind)
  fireEvent.change(input, { target: { files: [new File(['%PDF-1.4 sample'], 'Evidence.PDF', { type })] } })
  expect(screen.getByText(/Evidence\.PDF/)).toBeTruthy()
  expect(showError).not.toHaveBeenCalled()
})

test.each(['announcement', 'dtr'])('%s rejects unsupported extensions even with a claimed PDF MIME', async kind => {
  const input = await picker(kind)
  fireEvent.change(input, { target: { files: [new File(['sample'], 'unsupported.exe', { type: 'application/pdf' })] } })
  expect(showError).toHaveBeenCalledWith(expect.stringMatching(/file type/i))
})

test.each(['announcement', 'dtr'])('%s rejects empty files', async kind => {
  const input = await picker(kind)
  fireEvent.change(input, { target: { files: [new File([], 'empty.pdf')] } })
  expect(showError).toHaveBeenCalledWith(expect.stringMatching(/empty/i))
})

test('DTR accepts a 10 MiB file and rejects a larger replacement without retaining the old selection', async () => {
  const input = await picker('dtr')
  fireEvent.change(input, { target: { files: [new File([new Uint8Array(10 * 1024 * 1024)], 'valid.png')] } })
  // The attached file now shows as an upload card (name + progress bar).
  expect(screen.getByRole('progressbar', { name: 'Upload progress for valid.png' })).toBeTruthy()
  fireEvent.change(input, { target: { files: [new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'too-large.png')] } })
  expect(showError).toHaveBeenCalledWith('File size must not exceed 10 MB.')
  expect(screen.queryByRole('progressbar', { name: 'Upload progress for valid.png' })).toBeNull()
})
