import { esc } from './printTemplates'
import { formatTime12Hour } from './dates'

/**
 * Official Business-Going Slip (OB-GOS) — print layout that mirrors the PCGG
 * "ob-GOS" form: legal paper, a framed sheet holding two identical copies
 * separated by a centre line. Only what the employee filed is pre-filled; the
 * "Excuse from" boxes, the guard's TIME OUT/IN and the guard signature stay
 * blank because they are completed by hand.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

// Date-only strings are formatted without Date() so time zones can't shift the day.
function longDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''))
  if (!match) return ''
  return `${MONTHS[Number(match[2]) - 1]} ${Number(match[3])}, ${match[1]}`
}

const STYLES = `
  @page { size: 8.5in 13in; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { background: #e5e7eb; color: #000; font-family: Calibri, Carlito, Arial, sans-serif; font-size: 11pt; }
  .sheet { position: relative; width: 8.5in; height: 13in; margin: 0 auto; background: #fff; padding: 0.55in 0 0 0.62in; }
  .frame { display: flex; width: 7.24in; height: 8.62in; border: 1.5pt solid #000; }
  .copy { width: 50%; padding: 0.22in 0.31in 0; }
  .copy + .copy { border-left: 1.5pt solid #000; }
  .head { text-align: center; font-family: Cambria, Georgia, serif; line-height: 1.15; margin-bottom: 0.08in; }
  .head img { display: block; width: 0.47in; height: 0.47in; margin: 0 auto 0.1in; }
  .head .republic { font-size: 8pt; }
  .head .agency { font-size: 10pt; font-weight: 700; }
  .head .title { font-family: Calibri, Carlito, Arial, sans-serif; font-size: 11pt; font-weight: 700; margin-top: 0.1in; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  td { border: 0.5pt solid #000; padding: 0 0.075in; vertical-align: top; line-height: 1.15; }
  .note { font-size: 8pt; font-weight: 700; padding-top: 0.02in; padding-bottom: 0.02in; }
  .note span { font-weight: 400; }
  .value { font-weight: 700; min-height: 1.15em; overflow-wrap: anywhere; }
  .gap { height: 1.15em; }
  .box { display: inline-block; width: 0.19in; height: 0.18in; border: 0.75pt solid #000; vertical-align: middle; margin-right: 0.08in; }
  .check { display: flex; align-items: center; height: 0.3in; }
  .line { border-bottom: 1.5pt solid #000; min-height: 1.15em; text-align: center; font-weight: 700; margin-top: 0.1in; }
  .caption { text-align: center; }
  .small { font-size: 9pt; }
  @media print {
    html, body { background: #fff; }
    .sheet { margin: 0; }
  }
`

function slipCopy(slip) {
  const approved = slip.status === 'Approved'
  const scheduled = slip.time_out || slip.time_in
    ? `Scheduled: out ${esc(formatTime12Hour(slip.time_out))} · in ${esc(formatTime12Hour(slip.time_in))}`
    : ''
  return `<div class="copy">
    <div class="head">
      <img src="/pcgg-logo.png" alt="PCGG seal" />
      <div class="republic">Republic of the Philippines</div>
      <div class="agency">PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT</div>
      <div class="title">(Official Business-Going Slip)</div>
    </div>
    <table>
      <tr><td class="note">Note<span>:</span> THIS FORM MUST BE FORWARDED TO THE HUMAN RESOURCE MANAGEMENT DIVISION WITH A CERTIFICATE OF APPEARANCE/NECESSARY DOCUMENT TO SUPPORT THIS REQUEST, IMMEDIATELY UPON REPORTING BACK FROM OFFICIAL BUSINESS.</td></tr>
      <tr><td>OB-GOS CONTROL NO. <span class="value">${esc(slip.pass_slip_id)}</span></td></tr>
      <tr><td>Name:<div class="value">${esc(slip.employee_name)}</div></td></tr>
      <tr><td>Department:<div class="value">${esc(slip.department)}</div></td></tr>
      <tr><td>Destination:<div class="value">${esc(slip.destination)}</div></td></tr>
      <tr><td>Purpose:<div class="value">${esc(slip.purpose)}</div><div class="gap"></div></td></tr>
      <tr><td>Date: <span class="value">${esc(longDate(slip.date))}</span>${scheduled ? `<div class="small">${scheduled}</div>` : ''}</td></tr>
      <tr><td>Excuse from:
        <div class="check"><span class="box"></span>Timing-In</div>
        <div class="check"><span class="box"></span>Timing-out</div>
      </td></tr>
      <tr><td>Approved by:
        <div class="line">${approved ? esc(slip.approver_name) : ''}</div>
        <div class="caption">(Immediate Supervisor)</div>
        <div class="gap"></div>
      </td></tr>
      <tr><td>TIME OUT:_________ &nbsp;&nbsp; TIME IN:__________
        <div class="gap"></div>
        GUARD ON DUTY:
        <div class="line"></div>
        <div class="caption">(Signature over Printed Name)</div>
      </td></tr>
    </table>
  </div>`
}

/** Full HTML document for one filed O.B. slip: two identical copies on legal paper. */
export function generateObSlipForm(slip) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>OB-GOS ${esc(slip.pass_slip_id)}</title>
    <style>${STYLES}</style></head><body><div class="sheet"><div class="frame">${slipCopy(slip)}${slipCopy(slip)}</div></div></body></html>`
}
