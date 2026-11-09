const fs = require('fs');
const path = require('path');

const EMP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
const INCOMING_DIR = '.incoming';

// Private file storage for employee documents. Nothing under rootDir is ever
// served statically — every read goes through an authorised API download.
//
// Layout (paths are stored relative to rootDir):
//   employees/<emp_id>/subfolder-<slot>/<unique>-<sanitised name>
// Legacy documents are bare filenames directly under rootDir until they are
// relocated by server/migrate-employee-documents.js.
function createDocumentStorage({ rootDir }) {
  const root = path.resolve(rootDir);

  function folderPath(empId, slot) {
    if (!EMP_ID_PATTERN.test(String(empId))) throw createError('Invalid employee ID.');
    if (!Number.isInteger(slot) || slot < 1) throw createError('Invalid subfolder.');
    return `employees/${empId}/subfolder-${slot}`;
  }

  // Containment check on every read/write/move: a stored path that would leave
  // rootDir (traversal, absolute path, tampered row) resolves to null.
  function resolve(relativePath) {
    if (!relativePath || typeof relativePath !== 'string') return null;
    const resolved = path.resolve(root, relativePath);
    return resolved.startsWith(root + path.sep) ? resolved : null;
  }

  function incomingDir() {
    return path.join(root, INCOMING_DIR);
  }

  async function ensureIncomingDir() {
    const directory = incomingDir();
    await fs.promises.mkdir(directory, { recursive: true });
    return directory;
  }

  async function ensureFolder(empId, slot) {
    await fs.promises.mkdir(resolve(folderPath(empId, slot)), { recursive: true });
  }

  async function moveFile(fromAbsolute, toAbsolute) {
    if (await isFile(toAbsolute)) throw createError('A file already exists at the destination.', 409);
    await fs.promises.mkdir(path.dirname(toAbsolute), { recursive: true });
    try {
      await fs.promises.rename(fromAbsolute, toAbsolute);
    } catch (err) {
      if (err.code !== 'EXDEV') throw err;
      await fs.promises.copyFile(fromAbsolute, toAbsolute);
      await fs.promises.unlink(fromAbsolute);
    }
  }

  // Moves an uploaded temp file into the employee's subfolder.
  async function save(tempPath, empId, slot, storedName) {
    if (path.basename(String(storedName)) !== storedName) throw createError('Invalid file name.');
    const relativePath = `${folderPath(empId, slot)}/${storedName}`;
    const target = resolve(relativePath);
    if (!target) throw createError('Invalid file path.');
    await moveFile(tempPath, target);
    return relativePath;
  }

  async function move(fromRelative, toRelative) {
    const from = resolve(fromRelative);
    const to = resolve(toRelative);
    if (!from || !to) throw createError('Invalid file path.');
    await moveFile(from, to);
  }

  async function isFile(absolutePath) {
    try {
      return (await fs.promises.stat(absolutePath)).isFile();
    } catch {
      return false;
    }
  }

  async function exists(relativePath) {
    const absolute = resolve(relativePath);
    return absolute ? isFile(absolute) : false;
  }

  async function readHeader(absolutePath, length) {
    const handle = await fs.promises.open(absolutePath, 'r');
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  // Removes a file this process just wrote or received (rejected/failed
  // upload). Never used for stored documents, which are archived, not deleted.
  async function discard(absolutePath) {
    if (!absolutePath) return;
    try {
      await fs.promises.unlink(absolutePath);
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('Document storage cleanup failed:', err.code);
    }
  }

  async function discardStored(relativePath) {
    const absolute = resolve(relativePath);
    if (absolute) await discard(absolute);
  }

  return {
    rootDir: root,
    incomingDir,
    ensureIncomingDir,
    folderPath,
    resolve,
    ensureFolder,
    save,
    move,
    exists,
    readHeader,
    discard,
    discardStored,
  };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createDocumentStorage, EMP_ID_PATTERN };
