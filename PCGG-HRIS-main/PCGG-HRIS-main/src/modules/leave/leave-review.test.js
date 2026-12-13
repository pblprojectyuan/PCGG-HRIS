import { describe, expect, test } from 'vitest'
import { previewApproval } from './leave-review'

const vlType = { code: 'VL', unit: 'working', credit: 'VL' }
const balances = { vacation_leave: 3.5, sick_leave: 10 }

describe('leave approval preview', () => {
  test('VL is with pay up to whole available credits; HR may lower it', () => {
    const preview = previewApproval({ leave_code: 'VL', days: 5 }, vlType, balances)
    expect(preview).toMatchObject({ adjustable: true, maxWithPay: 3, withPay: 3, withoutPay: 2 })
    expect(preview.certification.vl).toEqual({ earned: 3.5, less: 3, balance: 0.5 })
    expect(previewApproval({ leave_code: 'VL', days: 5 }, vlType, balances, '1')).toMatchObject({ withPay: 1, withoutPay: 4 })
    expect(previewApproval({ leave_code: 'VL', days: 5 }, vlType, balances, 9).withPay).toBe(3)
  })

  test('special leave is fully with pay and leaves VL/SL untouched; calendar leave is not adjustable', () => {
    const preview = previewApproval({ leave_code: 'ML', days: 105 }, { code: 'ML', unit: 'calendar' }, balances, 10)
    expect(preview).toMatchObject({ adjustable: false, withPay: 105, withoutPay: 0 })
    expect(preview.certification.sl).toEqual({ earned: 10, less: 0, balance: 10 })
  })

  test('monetization deducts the requested credits; terminal leave commutes everything', () => {
    expect(previewApproval({ leave_code: 'MONETIZATION', leave_details: { vl_days: 2, sl_days: 4 } }, { unit: 'none' }, balances).certification)
      .toEqual({ vl: { earned: 3.5, less: 2, balance: 1.5 }, sl: { earned: 10, less: 4, balance: 6 } })
    expect(previewApproval({ leave_code: 'TERMINAL' }, { unit: 'none' }, balances)).toMatchObject({ withPay: 13.5, withoutPay: 0 })
  })
})
