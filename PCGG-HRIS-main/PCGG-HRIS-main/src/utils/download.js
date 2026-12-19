export function downloadFilename(value) {
  const basename = String(value || '').normalize('NFC').split(/[\\/]/).pop()
  // eslint-disable-next-line no-control-regex -- strips control characters from file names on purpose
  const cleaned = basename.replace(/[<>:"|?*\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/g, '').trim()
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'download'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? `_${cleaned}` : cleaned
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = downloadFilename(filename)
  document.body.appendChild(link)
  try {
    link.click()
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  } finally {
    link.remove()
  }
  // Safari and mobile browsers may consume the URL after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
