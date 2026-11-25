const fs = require('fs');
const multer = require('multer');
const { randomBytes } = require('crypto');
const { SIGNATURE_BYTES, getFileType, matchesSignature, safeFilename } = require('./document-file-rules');

function createAttachmentUpload({ directory, maxFileSize, fileTypes, invalidTypeMessage }) {
  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => {
        fs.promises.mkdir(directory, { recursive: true }).then(() => cb(null, directory), cb);
      },
      filename: (req, file, cb) => cb(null, `${randomBytes(16).toString('hex')}-${safeFilename(file.originalname)}`),
    }),
    limits: { fileSize: maxFileSize },
    fileFilter: (req, file, cb) => {
      if (getFileType(file.originalname, fileTypes)) return cb(null, true);
      cb(Object.assign(new Error(invalidTypeMessage), { status: 400 }));
    },
  });

  return {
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
