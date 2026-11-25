// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AnnouncementBoard from './AnnouncementBoard'
import { apiBlob, apiGet } from '../../utils/api'
import { publishLiveRefresh } from '../../utils/live-refresh-events'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isHR: () => false }) }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError: vi.fn(), showConfirm: vi.fn() }),
}))
vi.mock('../../utils/api', () => ({
  apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), apiDelete: vi.fn(), api: vi.fn(), apiBlob: vi.fn(),
}))

const announcement = {
  id: 1, title: 'First announcement', content: 'Hello', announcement_type: 'Announcement',
  priority: 'Normal', is_published: true, user_read_at: '2026-01-01', created_at: '2026-01-01',
  author_first_name: 'Sample', author_last_name: 'Author', target_audience: 'All Employees',
  attachments: [{ filename: 'photo.jpg', originalName: 'Photo.JPG', size: 123 }],
}

beforeEach(() => {
  vi.clearAllMocks()
  apiGet.mockImplementation(url => Promise.resolve(url.startsWith('/departments') ? [] : [announcement]))
  apiBlob.mockResolvedValue(new Blob(['image'], { type: 'image/jpeg' }))
  URL.createObjectURL = vi.fn(() => 'blob:photo')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

test('shows authenticated image previews under attachments and releases the URL', async () => {
  const { unmount } = render(<AnnouncementBoard />)
  fireEvent.click(await screen.findByText('First announcement'))
  const image = await screen.findByRole('img', { name: 'Photo.JPG' })
  expect(image.getAttribute('src')).toBe('blob:photo')
  expect(apiBlob).toHaveBeenCalledWith('/announcements/1/download/0')
  unmount()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo')
})

test('refreshes announcements while visible without reopening the page', async () => {
  let refresh
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const originalSetInterval = window.setInterval
  vi.spyOn(window, 'setInterval').mockImplementation((callback, delay, ...args) => {
    if (delay === 5000) refresh = callback
    return originalSetInterval(callback, delay, ...args)
  })

  render(<AnnouncementBoard />)
  await screen.findByText('First announcement')
  apiGet.mockImplementation(url => Promise.resolve(url.startsWith('/departments') ? [] : [
    { ...announcement, id: 2, title: 'New announcement', attachments: [] },
  ]))
  await act(async () => { refresh() })
  await waitFor(() => expect(screen.getByText('New announcement')).toBeTruthy())
  expect(apiGet.mock.calls.filter(([url]) => url === '/departments')).toHaveLength(1)
})

test('refreshes announcements on a push signal without waiting for the timer', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  render(<AnnouncementBoard />)
  await screen.findByText('First announcement')
  apiGet.mockImplementation(url => Promise.resolve(url.startsWith('/departments') ? [] : [
    { ...announcement, id: 2, title: 'Pushed announcement', attachments: [] },
  ]))
  await act(async () => { publishLiveRefresh('announcements') })
  expect(screen.getByText('Pushed announcement')).toBeTruthy()
})
