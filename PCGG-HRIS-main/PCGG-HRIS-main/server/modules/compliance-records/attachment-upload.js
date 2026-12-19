const fs = require('fs');
const multer = require('multer');
const { randomBytes } = require('crypto');
const { SIGNATURE_BYTES, getFileType, matchesSignature, safeFilename } = require('./document-file-rules');

function createAttachmentUpload({ directory, maxFileSize, fileTypes, invalidTypeMessage }) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      fs.promises.mkdir(directory, { recursive: true }).then(() => cb(null, directory), cb);
    },
    filename: (req, file, cb) => cb(null, `${randomBytes(16).toString('hex')}-${safeFilename(file.originalname)}`),
  });
  const upload = multer({
    storage,
    // Bounded multipart: one file plus the form's text fields (reasons, ids).
    limits: { fileSize: maxFileSize, files: 1, fields: 20, fieldSize: 64 * 1024, parts: 24 },
    fileFilter: (req, file, cb) => {
      if (getFileType(file.originalname, fileTypes)) return cb(null, true);
      cb(Object.assign(new Error(invalidTypeMessage), { status: 400 }));
    },
  });

  // Verifies each stored file's leading bytes match its extension; deletes every file on failure.
  async function verifyFiles(files) {
    try {
      for (const file of files) {
        const type = getFileType(file.originalname, fileTypes);
        const handle = await fs.promises.open(file.path, 'r');
        let header;
        try {
          const buffer = Buffer.alloc(SIGNATURE_BYTES);
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
          header = buffer.subarray(0, bytesRead);
        } finally {
          await handle.close();
        }
        if (!type || !matchesSignature(type.extension, header, fileTypes)) {
          throw Object.assign(new Error(`${invalidTypeMessage} File content must match its extension.`), { status: 400 });
        }
        file.mimetype = type.mime;
      }
    } catch (validationError) {
      await Promise.all(files.map(file => fs.promises.unlink(file.path).catch(cleanupError => {
        if (cleanupError.code !== 'ENOENT') console.error('Attachment cleanup failed:', cleanupError.code);
      })));
      throw validationError;
    }
  }

  return {
    // Several files in one multipart request; each part's field name says what the file is.
    many({ maxFiles = 10 } = {}) {
      const manyUpload = multer({
        storage,
        limits: { fileSize: maxFileSize, files: maxFiles, fields: 10, fieldSize: 64 * 1024, parts: maxFiles + 10 },
        fileFilter: (req, file, cb) => {
          if (getFileType(file.originalname, fileTypes)) return cb(null, true);
          cb(Object.assign(new Error(invalidTypeMessage), { status: 400 }));
        },
      }).any();
      return (req, res, next) => manyUpload(req, res, async err => {
        if (err) {
          // Parts already written before the failure must not be left on disk.
          // Best-effort cleanup of rejected temp files; a missing file is fine.
          await Promise.all((req.files || []).map(file => fs.promises.unlink(file.path).catch(() => {})));
          return next(err);
        }
        if (!req.files || !req.files.length) return next();
        try {
          await verifyFiles(req.files);
        } catch (validationError) {
          return next(validationError);
        }
        next();
      });
    },
    single(field) {
      const receive = upload.single(field);
      return (req, res, next) => receive(req, res, async err => {
        if (err || !req.file) return next(err);
        try {
          const type = getFileType(req.file.originalname, fileTypes);
          const handle = await fs.promises.open(req.file.path, 'r');
          let header;
          try {
            const buffer = Buffer.alloc(SIGNATURE_BYTES);
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
            header = buffer.subarray(0, bytesRead);
          } finally {
            await handle.close();
          }
          if (!type || !matchesSignature(type.extension, header, fileTypes)) {
            throw Object.assign(new Error(`${invalidTypeMessage} File content must match its extension.`), { status: 400 });
          }
          req.file.mimetype = type.mime;
        } catch (validationError) {
          try {
            await fs.promises.unlink(req.file.path);
          } catch (cleanupError) {
            if (cleanupError.code !== 'ENOENT') console.error('Attachment cleanup failed:', cleanupError.code);
          }
          return next(validationError);
        }
        next();
      });
    },
  };
}

module.exports = { createAttachmentUpload };
