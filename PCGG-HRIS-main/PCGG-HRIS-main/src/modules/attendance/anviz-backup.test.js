import { describe, expect, it, vi } from 'vitest'
import { anvizBackupRows, convertAnvizBackup } from './anviz-backup'

const backup = (hex) => Uint8Array.from(hex.match(/../g) ?? [], byte => parseInt(byte, 16)).buffer

describe('Anviz BAK.KQ conversion', () => {
  it('keeps punch order, numeric IDs, device-local seconds, and raw unknown codes', () => {
    const data = backup([
      '000004',
      '00000f423f000151810100000000',
      '000000000a000000000101000000',
      '000000000a000000000102000000',
      '000000000a0000000001ff000000',
    ].join(''))

    const [columns, first, ...otherPunches] = anvizBackupRows(data)
    expect(columns).toEqual(['User ID', 'Timestamp', 'Type'])
    expect(first[0]).toBe(999999)
    expect(first[1].value).toBeCloseTo(36528 + 1 / 86400, 9)
    expect(first[2]).toBe('IN')
    expect(otherPunches.map(row => row[2])).toEqual(['OUT', 'BREAK', 255])
  })

  it.each([
    ['', /missing the Anviz backup header/],
    ['000000', /contains no punches/],
    ['0000010000', /incomplete or does not use/],
    ['00000100000f423f00015181010000000000', /incomplete or does not use/],
  ])('rejects malformed or empty backups (%s)', (hex, message) => {
    expect(() => anvizBackupRows(backup(hex))).toThrow(message)
  })

  it('rejects oversized backups before reading the file', async () => {
    const file = { name: 'BAK.KQ', size: 3 + 100_001 * 14, arrayBuffer: vi.fn() }
    await expect(convertAnvizBackup(file)).rejects.toThrow(/at most 100,000 punches/)
    expect(file.arrayBuffer).not.toHaveBeenCalled()
  })
})
