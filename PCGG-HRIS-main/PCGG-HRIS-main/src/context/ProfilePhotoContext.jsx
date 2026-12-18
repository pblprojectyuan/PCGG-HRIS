import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useAuth } from './AuthContext'
import { apiBlob, apiGet, apiUpload } from '../utils/api'
import { ProfilePhotoReloadError } from '../modules/core-hr/profile-photo'

const ProfilePhotoContext = createContext(null)

async function readImage() {
  const blob = await apiBlob('/profile-photo/image')
  if (blob.type !== 'image/jpeg' || !blob.size || blob.size > 1024 * 1024) {
    throw new Error('Unexpected profile photo image response.')
  }
  return URL.createObjectURL(blob)
}

export function ProfilePhotoProvider({ children }) {
  const { user } = useAuth()
  const empId = user?.emp_id
  const currentEmpId = useRef(empId)
  const operation = useRef(0)
  currentEmpId.current = empId
  const [response, setResponse] = useState({ empId: null, photo: null, url: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let cancelled = false
    const request = ++operation.current
    setResponse({ empId: null, photo: null, url: '' })
    setError('')
    setLoading(!!empId)
    if (!empId) return () => { cancelled = true }
    async function load() {
      let url = ''
      try {
        const data = await apiGet('/profile-photo')
        if (cancelled || request !== operation.current) return
        if (!data || !Object.hasOwn(data, 'photo') || (data.photo !== null && !data.photo?.id)) {
          throw new Error('Unexpected profile photo metadata response.')
        }
        if (data.photo) url = await readImage()
        if (cancelled || request !== operation.current) { if (url) URL.revokeObjectURL(url); return }
        setResponse({ empId, photo: data.photo, url })
      } catch (err) {
        if (!cancelled && request === operation.current) {
          console.error('Profile photo load failed:', err)
          setError('Your profile photo could not be loaded. Retry, or choose a new photo in Profile Management from the profile menu.')
        }
      } finally {
        if (!cancelled && request === operation.current) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true; operation.current++ }
  }, [empId, retry])

  useEffect(() => () => { if (response.url) URL.revokeObjectURL(response.url) }, [response.url])

  // onProgress({ loaded, total }) reports bytes sent, for the upload progress bar.
  async function savePhoto(file, onProgress) {
    const account = empId
    const request = ++operation.current
    const form = new FormData()
    form.append('file', file)
    setError('')
    setLoading(true)
    try {
      const data = await apiUpload('/profile-photo', form, { method: 'PUT', onProgress })
      try {
        if (currentEmpId.current !== account || request !== operation.current || !data.photo?.id) throw new Error('Account changed or photo metadata was missing.')
        const url = await readImage()
        if (currentEmpId.current !== account || request !== operation.current) { URL.revokeObjectURL(url); throw new Error('Account changed.') }
        setResponse({ empId: account, photo: data.photo, url })
      } catch (err) {
        console.error('Saved profile photo could not be displayed:', err)
        const message = 'Your photo was saved, but could not be displayed. Select Retry profile photo before uploading again.'
        if (currentEmpId.current === account && request === operation.current) setError(message)
        throw new ProfilePhotoReloadError(message)
      }
    } finally {
      if (currentEmpId.current === account && request === operation.current) setLoading(false)
    }
  }

  const imageFailed = () => {
    setResponse(current => ({ ...current, url: '' }))
    setError('Your profile photo could not be displayed. Retry, or choose a new photo in Profile Management from the profile menu.')
  }

  return <ProfilePhotoContext.Provider value={{
    imageUrl: response.empId === empId ? response.url : '',
    loading, error, savePhoto, imageFailed, reload: () => setRetry(value => value + 1),
  }}>{children}</ProfilePhotoContext.Provider>
}

export const useProfilePhoto = () => useContext(ProfilePhotoContext)
