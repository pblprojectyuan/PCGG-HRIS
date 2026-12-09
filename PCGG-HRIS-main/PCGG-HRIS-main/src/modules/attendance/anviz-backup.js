import writeExcelFile from 'write-excel-file/universal-single-thread'

const HEADER_BYTES = 3
const RECORD_BYTES = 14
const MAX_RECORDS = 100_000
const MAX_BACKUP_BYTES = HEADER_BYTES + MAX_RECORDS * RECORD_BYTES
const SIZE_ERROR = 'The converter supports backups of at most 100,000 punches.'

// Anviz stores seconds since 2000-01-02 in device-local time, without an offset.
const ANVIZ_EPOCH_EXCEL_DAY = 36527
const SECONDS_PER_DAY = 86400
const PUNCH_TYPES = ['IN', 'OUT', 'BREAK']

function readUint24(view, offset) {
  return view.getUint8(offset) * 65536 + view.getUint16(offset + 1)
}

export function anvizBackupRows(buffer) {
  if (buffer.byteLength > MAX_BACKUP_BYTES) throw new Error(SIZE_ERROR)
  if (buffer.byteLength < HEADER_BYTES) {
    throw new Error('The file is missing the Anviz backup header.')
  }

  const view = new DataView(buffer)
  const count = readUint24(view, 0)
  if (buffer.byteLength !== HEADER_BYTES + count * RECORD_BYTES) {
    throw new Error('The backup is incomplete or does not use the supported Anviz BAK.KQ format.')
  }
  if (count === 0) throw new Error('The Anviz backup contains no punches.')

  const rows = [['User ID', 'Timestamp', 'Type']]
  for (let offset = HEADER_BYTES; offset < view.byteLength; offset += RECORD_BYTES) {
    const userId = readUint24(view, offset + 2)
    const seconds = view.getUint32(offset + 5)
    const code = view.getUint8(offset + 10)
    rows.push([
      userId,
      { value: ANVIZ_EPOCH_EXCEL_DAY + seconds / SECONDS_PER_DAY, format: 'yyyy-mm-dd hh:mm:ss' },
      PUNCH_TYPES[code] ?? code,
    ])
  }
  return rows
}

export async function convertAnvizBackup(file) {
  if (!file.name.toLowerCase().endsWith('.kq')) {
    throw new Error('Choose an Anviz BAK.KQ backup (.kq).')
  }
  if (file.size > MAX_BACKUP_BYTES) throw new Error(SIZE_ERROR)
  const rows = anvizBackupRows(await file.arrayBuffer())
  return writeExcelFile([{ sheet: 'Punches', data: rows, columns: [{ width: 14 }, { width: 24 }, { width: 14 }] }]).toBlob()
}
