const path = require('path');

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const SIGNATURE_BYTES = 8;

// Extension allow-list. The client-supplied MIME type is never trusted: the
// stored MIME type comes from this table and the file's leading bytes must
// match the signature for its extension.
const FILE_TYPES = {
  '.pdf': { mime: 'application/pdf', signatures: [[0x25, 0x50, 0x44, 0x46, 0x2d]] },
  '.png': { mime: 'image/png', signatures: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  '.jpg': { mime: 'image/jpeg', signatures: [[0xff, 0xd8, 0xff]] },
  '.jpeg': { mime: 'image/jpeg', signatures: [[0xff, 0xd8, 0xff]] },
  '.doc': { mime: 'application/msword', signatures: [[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]] },
  '.docx': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    signatures: [[0x50, 0x4b, 0x03, 0x04]],
  },
};

const ALLOWED_TYPES_LABEL = 'PDF, DOC, DOCX, JPG or PNG';

const ANNOUNCEMENT_FILE_TYPES = {
  ...FILE_TYPES,
  '.xls': { ...FILE_TYPES['.doc'], mime: 'application/vnd.ms-excel' },
  '.xlsx': {
    ...FILE_TYPES['.docx'],
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
};

const DTR_FILE_TYPES = Object.fromEntries(
  ['.pdf', '.jpg', '.jpeg', '.png'].map(extension => [extension, FILE_TYPES[extension]])
);

// Strips path separators/traversal from a client-supplied filename so it can
// never escape the storage directory (e.g. "../../x" or "C:\x" originals).
function safeFilename(originalname) {
  return path
    .basename(String(originalname || '').replace(/\\/g, '/'))
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/^\.+/, '_')
    .slice(-150) || 'file';
}

// Display names (titles) may contain ordinary punctuation but never control
// characters; whitespace is collapsed so lookalike names are easy to spot.
function sanitizeDisplayName(value, maxLength = 255) {
  const cleaned = String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, maxLength);
}

function getFileType(filename, fileTypes = FILE_TYPES) {
  const extension = path.extname(String(filename || '')).toLowerCase();
  const type = fileTypes[extension];
  return type ? { extension, ...type } : null;
}

function matchesSignature(extension, header, fileTypes = FILE_TYPES) {
  const type = fileTypes[extension];
  if (!type || !header) return false;
  return type.signatures.some(signature =>
    header.length >= signature.length && signature.every((byte, index) => header[index] === byte));
}

// Keeps the original extension on a renamed file so its type never changes.
function withExtension(name, extension) {
  const base = String(name || '');
  return base.toLowerCase().endsWith(extension.toLowerCase()) ? base : `${base}${extension}`;
}

module.exports = {
  MAX_FILE_SIZE,
  SIGNATURE_BYTES,
  FILE_TYPES,
  ANNOUNCEMENT_FILE_TYPES,
  DTR_FILE_TYPES,
  ALLOWED_TYPES_LABEL,
  safeFilename,
  sanitizeDisplayName,
  getFileType,
  matchesSignature,
  withExtension,
};
