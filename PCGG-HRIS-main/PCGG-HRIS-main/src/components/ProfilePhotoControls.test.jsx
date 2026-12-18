// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ProfilePhotoProvider, useProfilePhoto } from '../context/ProfilePhotoContext'
import ProfileAvatar from './ProfileAvatar'
import ProfilePhotoControls from './ProfilePhotoControls'

const CROP_AREA = { x: 10, y: 20, width: 300, height: 300 }
const { auth, apiGet, apiPut, apiBlob, loadImage, cropProfilePhoto } = vi.hoisted(() => ({
  auth: { user: null }, apiGet: vi.fn(), apiPut: vi.fn(), apiBlob: vi.fn(), loadImage: vi.fn(), cropProfilePhoto: vi.fn(),
}))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../utils/api', () => ({ apiGet, apiPut, apiBlob, apiUpload: (url, body) => apiPut(url, body) }))
// jsdom cannot decode images or draw to canvas; the crop maths is exercised in the browser.
vi.mock('../modules/core-hr/profile-photo', async importOriginal => ({ ...(await importOriginal()), loadImage, cropProfilePhoto }))
vi.mock('react-easy-crop', async () => {
  const { useEffect } = await import('react')
  return {
    default: function Cropper({ image, aspect, onCropComplete, mediaProps }) {
      useEffect(() => { onCropComplete({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 20, width: 300, height: 300 }) }, [])
      return <img src={image} data-aspect={aspect} {...mediaProps} />
    },
  }
})

let photo
let sequence
let cropped
beforeEach(() => {
  vi.resetAllMocks()
  auth.user = { emp_id: 'SELF-1', first_name: 'Sample', last_name: 'User' }
  photo = null
  sequence = 0
  cropped = new File(['cropped jpeg'], 'profile-photo.jpg', { type: 'image/jpeg' })
  class TestURL extends URL {}
  TestURL.createObjectURL = vi.fn(() => `blob:photo-${++sequence}`)
  TestURL.revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', TestURL)
  apiGet.mockImplementation(async () => ({ photo }))
  apiBlob.mockResolvedValue(new Blob(['jpeg bytes'], { type: 'image/jpeg' }))
  apiPut.mockImplementation(async () => {
    photo = { id: 'photo-id', uploaded_at: '2026-11-14T00:00:00Z' }
    return { photo }
  })
  loadImage.mockResolvedValue({})
  cropProfilePhoto.mockImplementation(async () => cropped)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function PhotoNotice() {
  const { error, reload } = useProfilePhoto()
  return error && <div role="alert">{error}<button onClick={reload}>Retry profile photo</button></div>
}
const open = () => render(<ProfilePhotoProvider>
  <PhotoNotice /><ProfileAvatar className="settings-avatar" /><ProfilePhotoControls /><ProfileAvatar className="sidebar-avatar" />
</ProfilePhotoProvider>)
const ready = () => waitFor(() => expect(screen.getByRole('button', { name: 'Change profile photo' }).disabled).toBe(false))
const choose = (file = new File(['png bytes'], 'photo.png', { type: 'image/png' })) => {
  fireEvent.change(screen.getByLabelText('Choose profile photo'), { target: { files: [file] } })
  return file
}
const cropper = () => screen.findByRole('img', { name: 'Selected profile photo preview' })
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save profile photo' }))

test('no saved photo uses initials without making an image request', async () => {
  open()
  await ready()
  expect(screen.getAllByText('SU')).toHaveLength(2)
  expect(apiGet).toHaveBeenCalledWith('/profile-photo')
  expect(apiBlob).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a 1:1 crop is required; the cropped image, not the original, is uploaded and shown everywhere', async () => {
  open()
  await ready()
  const original = choose()
  expect((await cropper()).dataset.aspect).toBe('1')
  expect(screen.getByRole('group', { name: 'Crop profile photo' })).toBeTruthy()
  expect(apiPut).not.toHaveBeenCalled()
  save()
  await screen.findByText('Your profile photo has been saved.')
  expect(cropProfilePhoto).toHaveBeenCalledWith('blob:photo-1', CROP_AREA)
  expect(apiPut.mock.calls[0][0]).toBe('/profile-photo')
  expect([...apiPut.mock.calls[0][1].keys()]).toEqual(['file'])
  expect(apiPut.mock.calls[0][1].get('file')).toBe(cropped)
  expect(apiPut.mock.calls[0][1].get('file')).not.toBe(original)
  const avatars = screen.getAllByRole('img', { name: 'Your profile photo' })
  expect(avatars).toHaveLength(2)
  expect(avatars[0].src).toBe(avatars[1].src)
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo-1')
  cleanup()
  open()
  await ready()
  expect(screen.getAllByRole('img', { name: 'Your profile photo' })).toHaveLength(2)
})

test('the zoom slider adjusts the crop', async () => {
  open()
  await ready()
  choose()
  await cropper()
  const zoom = screen.getByLabelText('Zoom')
  fireEvent.change(zoom, { target: { value: '2.5' } })
  expect(zoom.value).toBe('2.5')
})

test('cancel releases preview resources without saving', async () => {
  open()
  await ready()
  choose()
  await cropper()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel photo' }))
  expect(screen.queryByRole('img')).toBeNull()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo-1')
  expect(apiPut).not.toHaveBeenCalled()
})

test('invalid, empty and oversized files are rejected, while exactly 2 MiB can be cropped', async () => {
  open()
  await ready()
  choose(new File(['svg'], 'photo.svg'))
  expect(screen.getByRole('alert').textContent).toContain('JPEG or PNG')
  choose(new File([], 'photo.png'))
  expect(screen.getByRole('alert').textContent).toContain('empty')
  choose(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'photo.png'))
  expect(screen.getByRole('alert').textContent).toContain('2 MB')
  choose(new File([new Uint8Array(2 * 1024 * 1024)], 'photo.png'))
  expect(await cropper()).toBeTruthy()
  expect(apiPut).not.toHaveBeenCalled()
})

test('undecodable images never reach the cropper and cannot be submitted', async () => {
  loadImage.mockRejectedValueOnce(new Error('decode failed'))
  open()
  await ready()
  choose()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be read')
  expect(screen.queryByRole('img', { name: 'Selected profile photo preview' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Save profile photo' })).toBeNull()
  expect(apiPut).not.toHaveBeenCalled()
})

test('failed uploads preserve the crop for retry and do not claim success', async () => {
  apiPut.mockRejectedValueOnce(new Error('Please try again later.'))
  open()
  await ready()
  choose()
  await cropper()
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('could not be saved')
  expect(screen.getByRole('img', { name: 'Selected profile photo preview' })).toBeTruthy()
  expect(screen.queryByText('Your profile photo has been saved.')).toBeNull()
})

test('crop failures are reported without uploading', async () => {
  cropProfilePhoto.mockRejectedValueOnce(new Error('Your browser could not crop this photo.'))
  open()
  await ready()
  choose()
  await cropper()
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('could not crop this photo')
  expect(apiPut).not.toHaveBeenCalled()
})

test('a committed upload with failed retrieval is explicit and retried without another upload', async () => {
  apiBlob.mockRejectedValueOnce(new Error('Read failed'))
  open()
  await ready()
  choose()
  await cropper()
  save()
  expect((await screen.findByRole('alert')).textContent).toContain('was saved, but could not be displayed')
  expect(screen.queryByRole('img', { name: 'Selected profile photo preview' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry profile photo' }))
  await ready()
  expect(screen.getAllByRole('img', { name: 'Your profile photo' })).toHaveLength(2)
  expect(apiPut).toHaveBeenCalledTimes(1)
})

test('old account reads cannot display a photo after account switching', async () => {
  let resolveOld
  apiGet.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
  const view = open()
  auth.user = { emp_id: 'SELF-2', first_name: 'Another', last_name: 'User' }
  view.rerender(<ProfilePhotoProvider><PhotoNotice /><ProfileAvatar /><ProfilePhotoControls /></ProfilePhotoProvider>)
  await ready()
  resolveOld({ photo: { id: 'old-photo' } })
  await waitFor(() => expect(screen.getByText('AU')).toBeTruthy())
  expect(apiBlob).not.toHaveBeenCalled()
  expect(screen.queryByRole('img')).toBeNull()
})

test('leaving Settings during an upload does not access the removed file input', async () => {
  let resolveUpload
  apiPut.mockImplementationOnce(() => new Promise(resolve => { resolveUpload = resolve }))
  const view = open()
  await ready()
  choose()
  await cropper()
  save()
  await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(1))
  view.unmount()
  await act(async () => { resolveUpload({ photo: { id: 'saved-photo' } }) })
  expect(apiBlob).not.toHaveBeenCalled()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo-1')
})
