/**
 * Preview of the HR action (7.A certification + 7.C split) shown before HR
 * approves. Mirrors server/modules/leave/leave-rules.js; the server re-checks
 * and is authoritative.
 */

const round3 = value => Math.round(Number(value) * 1000) / 1000

/**
 * @param {object} app     leave application (GET /api/leave item)
 * @param {object} type    policy type (GET /api/leave/policy) or null
 * @param {{vacation_leave:number, sick_leave:number}} balances
 * @param {number|string} [requestedWithPay]
 */
export function previewApproval(app, type, balances = {}, requestedWithPay) {
  const VL = round3(balances.vacation_leave || 0)
  const SL = round3(balances.sick_leave || 0)
  const days = Number(app.days) || 0
  const deductions = { VL: 0, SL: 0 }
  let withPay = days
  let maxWithPay = days
  let adjustable = false

  if (app.leave_code === 'MONETIZATION') {
    deductions.VL = Number(app.leave_details?.vl_days) || 0
    deductions.SL = Number(app.leave_details?.sl_days) || 0
    withPay = deductions.VL + deductions.SL
    maxWithPay = withPay
  } else if (app.leave_code === 'TERMINAL') {
    deductions.VL = VL
    deductions.SL = SL
    withPay = round3(VL + SL)
    maxWithPay = withPay
  } else {
    adjustable = type?.unit === 'working'
    if (type?.credit) {
      const available = Math.max(0, Math.floor(type.credit === 'VL' ? VL : SL))
      maxWithPay = Math.min(days, available)
    }
    withPay = maxWithPay
    const requested = requestedWithPay === '' || requestedWithPay === undefined || requestedWithPay === null
      ? null : Number(requestedWithPay)
    if (adjustable && Number.isInteger(requested) && requested >= 0 && requested <= maxWithPay) withPay = requested
    if (type?.credit) deductions[type.credit] = withPay
  }

  const withoutPay = ['MONETIZATION', 'TERMINAL'].includes(app.leave_code) ? 0 : Math.max(0, days - withPay)
  return {
    adjustable,
    maxWithPay,
    withPay,
    withoutPay,
    certification: {
      vl: { earned: VL, less: deductions.VL, balance: round3(VL - deductions.VL) },
      sl: { earned: SL, less: deductions.SL, balance: round3(SL - deductions.SL) },
    },
  }
}
