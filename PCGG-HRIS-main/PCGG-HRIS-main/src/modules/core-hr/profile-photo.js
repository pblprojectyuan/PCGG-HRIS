export const MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024

export function validateProfilePhotoFile(file) {
  if (!file) return 'Choose a profile photo.'
  if (!/\.(jpe?g|png)$/i.test(file.name)) return 'Choose a JPEG or PNG photo.'
  if (!file.size) return 'This file is empty. Choose a photo with content.'
  if (file.size > MAX_PROFILE_PHOTO_BYTES) return 'Choose a photo no larger than 2 MB.'
  return ''
}

export class ProfilePhotoReloadError extends Error {}
