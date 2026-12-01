export const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024

export function validateProfilePhotoFile(file) {
  if (!file) return 'Choose a profile photo.'
  if (!/\.(jpe?g|png)$/i.test(file.name)) return 'Choose a JPEG or PNG photo.'
  if (!file.size) return 'This file is empty. Choose a photo with content.'
  if (file.size > MAX_PROFILE_PHOTO_BYTES) return 'Choose a photo no larger than 2 MB.'
  return ''
}

export class ProfilePhotoReloadError extends Error {}

export const PROFILE_PHOTO_OUTPUT_SIZE = 512

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('This image could not be read. Choose another JPEG or PNG photo.'))
    image.src = src
  })
}

/** Draws the selected 1:1 area into a square JPEG (max 512 px) ready for upload. */
export async function cropProfilePhoto(src, area) {
  if (!area || !(area.width > 0) || !(area.height > 0)) throw new Error('Adjust the crop area before saving.')
  const image = await loadImage(src)
  const size = Math.max(1, Math.min(PROFILE_PHOTO_OUTPUT_SIZE, Math.round(area.width)))
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Your browser could not crop this photo.')
  // JPEG has no transparency; flatten transparent PNG areas onto white.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, size, size)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, size, size)
  const blob = await new Promise((resolve, reject) => canvas.toBlob(
    result => result ? resolve(result) : reject(new Error('Your browser could not crop this photo.')), 'image/jpeg', 0.92))
  return new File([blob], 'profile-photo.jpg', { type: 'image/jpeg' })
}
