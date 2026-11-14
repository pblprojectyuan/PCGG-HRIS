const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const sharp = require('sharp');
const { FILE_TYPES, getFileType, matchesSignature } = require('../compliance-records/document-file-rules');

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const PHOTO_FILE_TYPES = Object.fromEntries(['.jpg', '.jpeg', '.png'].map(extension => [extension, FILE_TYPES[extension]]));
const metadata = row => ({ id: row.id, uploaded_at: row.uploaded_at });

function createProfilePhotoService({ pool, storage }) {
  async function getCurrent(empId) {
    const result = await pool.query(
      'SELECT id, filepath, uploaded_at FROM profile_photos WHERE emp_id = $1 AND archived_at IS NULL',
      [empId]
    );
    return result.rows[0] || null;
  }

  async function getMetadata(empId) {
    const row = await getCurrent(empId);
    return { photo: row ? metadata(row) : null };
  }

  async function getImage(empId) {
    const row = await getCurrent(empId);
    if (!row) throw photoError('No profile photo has been saved.', 404, 'NOT_FOUND');
    const filePath = storage.resolve(row.filepath);
    if (!filePath) throw photoError('Your stored photo is unavailable. Upload a new photo.', 404, 'FILE_MISSING');
    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) throw photoError('Your stored photo is unavailable. Upload a new photo.', 404, 'FILE_MISSING');
    } catch (err) {
      if (err.code === 'ENOENT') throw photoError('Your stored photo is unavailable. Upload a new photo.', 404, 'FILE_MISSING');
      throw err;
    }
    return filePath;
  }

  async function save(empId, file) {
    if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length) {
      throw photoError('Choose a JPEG or PNG photo with content.', 400, 'VALIDATION_FAILED');
    }
    if (file.buffer.length > MAX_PHOTO_BYTES) throw photoError('Choose a photo no larger than 2 MB.', 413, 'RESOURCE_LIMIT');
    const type = getFileType(file.originalname, PHOTO_FILE_TYPES);
    if (!type || !matchesSignature(type.extension, file.buffer, PHOTO_FILE_TYPES)) {
      throw photoError('Choose a valid JPEG or PNG photo. Its content must match its file extension.', 400, 'INVALID_FILE_TYPE');
    }
    let encoded;
    try {
      encoded = await sharp(file.buffer, { limitInputPixels: 16000000, failOn: 'warning' })
        .rotate().resize(512, 512, { fit: 'cover', withoutEnlargement: true })
        .jpeg({ quality: 85 }).toBuffer();
    } catch (err) {
      console.error('Profile photo decoding failed:', err.message);
      if (err.message.includes('pixel limit')) throw photoError('Choose a photo with no more than 16 million pixels.', 413, 'RESOURCE_LIMIT');
      throw photoError('This photo could not be read. Choose a valid JPEG or PNG photo.', 400, 'INVALID_FILE_TYPE');
    }
    if (encoded.length > 1024 * 1024) throw photoError('This photo is too complex to store. Choose a smaller image.', 413, 'RESOURCE_LIMIT');

    const id = randomUUID();
    const directory = await storage.ensureIncomingDir();
    const tempPath = path.join(directory, `${id}.jpg`);
    let tempWritten = false;
    let storedPath;
    let client;
    let transactionStarted = false;
    let commitStarted = false;
    try {
      await fs.promises.writeFile(tempPath, encoded, { flag: 'wx' });
      tempWritten = true;
      client = await pool.connect();
      await client.query('BEGIN');
      transactionStarted = true;
      const account = await client.query('SELECT emp_id FROM users WHERE emp_id = $1 FOR UPDATE', [empId]);
      if (!account.rows.length) throw photoError('Your account could not be found. Please sign in again.', 401, 'UNAUTHENTICATED');
      storedPath = await storage.save(tempPath, empId, 1, `${id}.jpg`);
      await client.query(
        'UPDATE profile_photos SET archived_at = NOW(), archived_by = $1 WHERE emp_id = $1 AND archived_at IS NULL',
        [empId]
      );
      const result = await client.query(
        `INSERT INTO profile_photos (id, emp_id, filepath, mimetype, file_size)
         VALUES ($1, $2, $3, 'image/jpeg', $4) RETURNING id, uploaded_at`,
        [id, empId, storedPath, encoded.length]
      );
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, 'PROFILE_PHOTO_UPDATED', 'user', $1, $2, $1, NOW())`,
        [empId, JSON.stringify({ photo_id: id, file_size: encoded.length })]
      );
      commitStarted = true;
      await client.query('COMMIT');
      return { photo: metadata(result.rows[0]) };
    } catch (err) {
      if (transactionStarted) {
        try { await client.query('ROLLBACK'); }
        catch (rollbackError) { console.error('Profile photo rollback failed:', rollbackError); }
      }
      // A failed COMMIT can have committed remotely; never remove its photo.
      if (storedPath && !commitStarted) await storage.discardStored(storedPath);
      throw err;
    } finally {
      if (tempWritten) await storage.discard(tempPath);
      if (client) client.release();
    }
  }

  return { getMetadata, getImage, save };
}

function photoError(message, status, code) {
  return Object.assign(new Error(message), { status, code });
}

module.exports = { createProfilePhotoService, MAX_PHOTO_BYTES, PHOTO_FILE_TYPES };
