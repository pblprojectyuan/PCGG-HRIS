import { esc } from './printTemplates'

/**
 * CS Form No. 6 (Revised 2020) — Application for Leave, PCGG edition.
 * Page 1 mirrors the official grid (items 1–7.D); page 2 carries the
 * Instructions and Requirements. Signatures stay blank for wet ink.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

const TYPES = [
  ['VL', 'Vacation Leave', 'Sec. 51, Rule XVI, Omnibus Rules Implementing E.O. No. 292'],
  ['FL', 'Mandatory/Forced Leave', 'Sec. 25, Rule XVI, Omnibus Rules Implementing E.O. No. 292'],
  ['SL', 'Sick Leave', 'Sec. 43, Rule XVI, Omnibus Rules Implementing E.O. No. 292'],
  ['ML', 'Maternity Leave', 'R.A. No. 11210 / IRR issued by CSC, DOLE and SSS'],
  ['PL', 'Paternity Leave', 'R.A. No. 8187 / CSC MC No. 71, s. 1998, as amended'],
  ['SPL', 'Special Privilege Leave', 'Sec. 21, Rule XVI, Omnibus Rules Implementing E.O. No. 292'],
  ['SOLO', 'Solo Parent Leave', 'RA No. 8972 / CSC MC No. 8, s. 2004'],
  ['STUDY', 'Study Leave', 'Sec. 68, Rule XVI, Omnibus Rules Implementing E.O. No. 292'],
  ['VAWC', '10-Day VAWC Leave', 'RA No. 9262 / CSC MC No. 15, s. 2005'],
  ['RL', 'Rehabilitation Privilege', 'Sec. 55, Rule XVI, Omnibus Rules Implementing E.O. No. 292'],
  ['SLBW', 'Special Leave Benefits for Women', 'RA No. 9710 / CSC MC No. 25, s. 2010'],
  ['SEL', 'Special Emergency (Calamity) Leave', 'CSC MC No. 2, s. 2012, as amended'],
  ['AL', 'Adoption Leave', 'R.A. No. 8552'],
]
// Legacy rows predate leave_code; their stored label identifies the type.
const CODE_BY_LABEL = new Map([...TYPES.map(([code, label]) => [label, code]),
  ['Monetization of Leave Credits', 'MONETIZATION'], ['Terminal Leave', 'TERMINAL']])

const INSTRUCTIONS = [
  ['Vacation leave', ['It shall be filed five (5) days in advance, whenever possible, of the effective date of such leave. Vacation leave within in the Philippines or abroad shall be indicated in the form for purposes of securing travel authority and completing clearance from money and work accountabilities.']],
  ['Mandatory/Forced leave', ['Annual five-day vacation leave shall be forfeited if not taken during the year. In case the scheduled leave has been cancelled in the exigency of the service by the head of agency, it shall no longer be deducted from the accumulated vacation leave. Availment of one (1) day or more Vacation Leave (VL) shall be considered for complying the mandatory/forced leave subject to the conditions under Section 25, Rule XVI of the Omnibus Rules Implementing E.O. No. 292.']],
  ['Sick leave*', ["It shall be filed immediately upon employee's return from such leave.", 'If filed in advance or exceeding five (5) days, application shall be accompanied by a medical certificate. In case medical consultation was not availed of, an affidavit should be executed by an applicant.']],
  ['Maternity leave* \u2013 105 days', ["Proof of pregnancy e.g. ultrasound, doctor\u2019s certificate on the expected date of delivery", 'Accomplished Notice of Allocation of Maternity Leave Credits (CS Form No. 6a), if needed', 'Seconded female employees shall enjoy maternity leave with full pay in the recipient agency.']],
  ['Paternity leave \u2013 7 days', ["Proof of child\u2019s delivery e.g. birth certificate, medical certificate and marriage contract"]],
  ['Special Privilege leave \u2013 3 days', ['It shall be filed/approved for at least one (1) week prior to availment, except on emergency cases. Special privilege leave within the Philippines or abroad shall be indicated in the form for purposes of securing travel authority and completing clearance from money and work accountabilities.']],
  ['Solo Parent leave \u2013 7 days', ['It shall be filed in advance or whenever possible five (5) days before going on such leave with updated Solo Parent Identification Card.']],
  ['Study leave* \u2013 up to 6 months', ["Shall meet the agency\u2019s internal requirements, if any;", 'Contract between the agency head or authorized representative and the employee concerned.']],
  ['VAWC leave \u2013 10 days', [
    "It shall be filed in advance or immediately upon the woman employee\u2019s return from such leave.",
    'It shall be accompanied by any of the following supporting documents:',
    'Barangay Protection Order (BPO) obtained from the barangay;',
    'Temporary/Permanent Protection Order (TPO/PPO) obtained from the court;',
    'If the protection order is not yet issued by the barangay or the court, a certification issued by the Punong Barangay/Kagawad or Prosecutor or the Clerk of Court that the application for the BPO, TPO or PPO has been filed with the said office shall be sufficient to support the application for the ten-day leave; or',
    'In the absence of the BPO/TPO/PPO or the certification, a police report specifying the details of the occurrence of violence on the victim and a medical certificate may be considered, at the discretion of the immediate supervisor of the woman employee concerned.',
  ]],
  ['Rehabilitation leave* \u2013 up to 6 months', ['Application shall be made within one (1) week from the time of the accident except when a longer period is warranted.', 'Letter request supported by relevant reports such as the police report, if any,', 'Medical certificate on the nature of the injuries, the course of treatment involved, and the need to undergo rest, recuperation, and rehabilitation, as the case may be.', 'Written concurrence of a government physician should be obtained relative to the recommendation for rehabilitation if the attending physician is a private practitioner, particularly on the duration of the period of rehabilitation.']],
  ['Special leave benefits for women* \u2013 up to 2 months', ['The application may be filed in advance, that is, at least five (5) days prior to the scheduled date of the gynecological surgery that will be undergone by the employee. In case of emergency, the application for special leave shall be filed immediately upon employee\u2019s return but during confinement the agency shall be notified of said surgery.', 'The application shall be accompanied by a medical certificate filled out by the proper medical authorities, e.g. the attending surgeon accompanied by a clinical summary reflecting the gynecological disorder which shall be addressed or was addressed by the said surgery; the histopathological report; the operative technique used for the surgery; the duration of the surgery including the peri-operative period (period of confinement around surgery); as well as the employees estimated period of recuperation for the same.']],
  ['Special Emergency (Calamity) leave \u2013 up to 5 days', ['The special emergency leave can be applied for a maximum of five (5) straight working days or staggered basis within thirty (30) days from the actual occurrence of the natural calamity/disaster. Said privilege shall be enjoyed once a year, not in every instance of calamity or disaster.', 'The head of office shall take full responsibility for the grant of special emergency leave and verification of the employee\u2019s eligibility to be granted thereof. Said verification shall include: validation of place of residence based on latest available records of the affected employee; verification that the place of residence is covered in the declaration of calamity area by the proper government agency; and such other proofs as may be necessary.']],
  ['Monetization of leave credits', ['Application for monetization of fifty percent (50%) or more of the accumulated leave credits shall be accompanied by letter request to the head of the agency stating the valid and justifiable reasons.']],
  ['Terminal leave*', ["Proof of employee\u2019s resignation or retirement or separation from the service."]],
  ['Adoption Leave', ['Application for adoption leave shall be filed with an authenticated copy of the Pre-Adoptive Placement Authority issued by the Department of Social Welfare and Development (DSWD).']],
]

function parts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''))
  return match ? { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) } : null
}

export function formatLongDate(value) {
  const date = parts(value)
  return date ? `${MONTHS[date.month]} ${date.day}, ${date.year}` : ''
}

/** "March 1 – 5, 2027", "March 30 – April 2, 2027", or a single date. */
export function formatInclusiveDates(start, end) {
  const from = parts(start)
  const to = parts(end)
  if (!from) return ''
  if (!to || start === end) return formatLongDate(start)
  if (from.year !== to.year) return `${formatLongDate(start)} \u2013 ${formatLongDate(end)}`
  if (from.month !== to.month) return `${MONTHS[from.month]} ${from.day} \u2013 ${MONTHS[to.month]} ${to.day}, ${to.year}`
  return `${MONTHS[from.month]} ${from.day} \u2013 ${to.day}, ${to.year}`
}

function money(value) {
  const amount = Number(value)
  return value === null || value === undefined || value === '' || Number.isNaN(amount)
    ? '' : `\u20b1${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function credits(value) {
  if (value === null || value === undefined || value === '') return ''
  const amount = Number(value)
  return Number.isNaN(amount) ? '' : amount.toLocaleString('en-PH', { maximumFractionDigits: 3 })
}

const box = checked => `<span class="box">${checked ? '\u2713' : ''}</span>`
const fill = (value, cls = '') => `<span class="fill ${cls}">${esc(value)}</span>`

const STYLES = `
  @page { size: A4 portrait; margin: 8mm 8mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { background: #e5e7eb; color: #000; font-family: 'Arial Narrow', Arial, sans-serif; font-size: 10pt; }
  .page { position: relative; width: 194mm; min-height: 281mm; margin: 0 auto 8mm; background: #fff; padding: 2mm 2mm 5mm; page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .form-no { font-style: italic; font-weight: 700; font-size: 8.5pt; line-height: 1.15; }
  .head { position: relative; display: flex; align-items: center; justify-content: center; gap: 4mm; margin-top: -4mm; }
  .head img { width: 17mm; height: 17mm; }
  .head .agency { text-align: center; line-height: 1.25; font-size: 9.5pt; }
  .head .agency strong { display: block; font-size: 10.5pt; }
  .stamp { position: absolute; right: 0; top: 2mm; width: 42mm; height: 16mm; border: 0.6pt solid #000; font-size: 7.5pt; text-align: center; padding-top: 1mm; }
  h1 { text-align: center; font-size: 15pt; margin: 2mm 0 1.5mm; letter-spacing: 0.3pt; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  td { border: 0.8pt solid #000; vertical-align: top; padding: 1.4mm 1.8mm; }
  .bar { text-align: center; font-weight: 700; padding: 1.2mm; }
  .label { font-size: 9pt; }
  .fill { display: inline-block; min-width: 25mm; border-bottom: 0.6pt solid #000; font-weight: 700; padding: 0 1mm; min-height: 1.15em; vertical-align: bottom; }
  .fill.wide { min-width: 52mm; }
  .fill.full { display: block; width: 100%; margin-top: 0.8mm; }
  .names { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 2mm; margin-top: 1mm; }
  .names div { font-weight: 700; text-transform: uppercase; min-height: 1.2em; }
  .muted { font-size: 8pt; }
  .type { display: flex; gap: 1.5mm; align-items: flex-start; margin: 1.45mm 0; line-height: 1.2; }
  .type small { font-size: 7.3pt; }
  .box { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 3.4mm; height: 3.4mm; border: 0.6pt solid #000; font-size: 8pt; font-weight: 700; line-height: 1; margin-right: 1mm; }
  .detail-head { font-style: italic; margin: 2.6mm 0 0.8mm; }
  .detail { display: flex; align-items: flex-end; gap: 1mm; margin: 1.2mm 0 1.2mm 4mm; }
  .detail .fill { flex: 1; min-width: 0; }
  .sign { margin-top: 8mm; text-align: center; }
  .sign .line { border-top: 0.6pt solid #000; width: 62mm; margin: 0 auto; padding-top: 0.5mm; font-size: 8.5pt; }
  .credits td { text-align: center; padding: 1.1mm; font-size: 9pt; }
  .credits td:first-child { text-align: left; }
  .generated { position: absolute; right: 2mm; bottom: 1mm; font-size: 7pt; color: #444; }
  .instructions h2 { text-align: center; font-size: 12pt; margin: 2mm 0 2mm; }
  .instructions .intro { font-size: 8.5pt; margin: 0 0 3mm; text-align: justify; }
  .instructions .cols { column-count: 2; column-gap: 6mm; font-size: 8.3pt; line-height: 1.3; text-align: justify; }
  .instructions h3 { font-size: 8.6pt; margin: 0 0 0.6mm; break-after: avoid; }
  .instructions ul { margin: 0 0 2.2mm; padding-left: 4mm; }
  .instructions li { margin-bottom: 0.5mm; }
  .instructions .note { font-size: 7.8pt; margin-top: 3mm; border-top: 0.6pt solid #000; padding-top: 1.5mm; }
  @media print { html, body { background: #fff; } .page { margin: 0; } }
`

function daysText(app) {
  const code = app.leave_code || CODE_BY_LABEL.get(app.leave_type)
  const details = app.leave_details || {}
  if (code === 'MONETIZATION') {
    const vl = Number(details.vl_days) || 0
    const sl = Number(details.sl_days) || 0
    return `${vl + sl} day(s) \u2014 VL ${vl}, SL ${sl}`
  }
  if (code === 'TERMINAL') return 'All accumulated leave credits'
  if (app.days === null || app.days === undefined) return ''
  const calendar = ['ML', 'STUDY', 'RL', 'SLBW', 'AL'].includes(code)
  return `${Number(app.days)} ${calendar ? 'calendar' : 'working'} day(s)`
}

function pageOne(app, generated) {
  const code = app.leave_code || CODE_BY_LABEL.get(app.leave_type) || null
  const details = app.leave_details || {}
  const legacy = details.vacation_where ? { location: /abroad/i.test(details.vacation_where) ? 'abroad' : 'within_ph', location_detail: details.vacation_where_text } : {}
  const where = details.location ? details : legacy
  const travel = code === 'VL' || code === 'SPL'
  const action = app.hr_action || null
  const decided = app.status === 'Approved' || app.status === 'Rejected'
  const approved = app.status === 'Approved'
  const othersLine = code === 'OTHERS' ? details.others_specify
    : code === 'MONETIZATION' || code === 'TERMINAL' ? app.leave_type : ''

  return `<section class="page">
    <div class="form-no">Civil Service Form No. 6<br/>Revised 2020</div>
    <div class="head">
      <img src="/pcgg-logo.png" alt="PCGG seal" />
      <div class="agency">Republic of the Philippines<strong>PRESIDENTIAL COMMISSION ON GOOD GOVERNMENT</strong>IRC Building, No. 82 EDSA, Mandaluyong City 1550</div>
      <div class="stamp">Stamp of Date of Receipt</div>
    </div>
    <h1>APPLICATION FOR LEAVE</h1>
    <table>
      <colgroup><col style="width:38%"/><col style="width:62%"/></colgroup>
      <tr>
        <td><span class="label">1.&nbsp; OFFICE/DEPARTMENT</span><div class="names" style="grid-template-columns:1fr"><div>${esc(app.office_department)}</div></div></td>
        <td><span class="label">2.&nbsp; NAME :&nbsp;&nbsp; (Last) &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; (First) &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; (Middle)</span>
          <div class="names"><div>${esc(app.last_name)}</div><div>${esc(app.first_name)}</div><div>${esc(app.middle_name)}</div></div></td>
      </tr>
      <tr>
        <td><span class="label">3.&nbsp; DATE OF FILING</span> ${fill(formatLongDate(app.date_filed))}</td>
        <td><span class="label">4.&nbsp; POSITION</span> ${fill(app.position_at_filing, 'wide')} &nbsp; <span class="label">5.&nbsp; SALARY</span> ${fill(money(app.salary_at_filing))}</td>
      </tr>
      <tr><td colspan="2" class="bar">6.&nbsp; DETAILS OF APPLICATION</td></tr>
      <tr>
        <td colspan="2" style="padding:0">
          <table><colgroup><col style="width:56%"/><col style="width:44%"/></colgroup><tr>
            <td style="border-width:0 0.8pt 0 0">
              <div class="label"><strong>6.A&nbsp; TYPE OF LEAVE TO BE AVAILED OF</strong></div>
              ${TYPES.map(([key, label, basis]) => `<div class="type">${box(code === key)}<span>${esc(label)} <small>(${esc(basis)})</small></span></div>`).join('')}
              <div class="detail" style="margin-left:0">Others: ${fill(othersLine)}</div>
            </td>
            <td style="border:0">
              <div class="label"><strong>6.B&nbsp; DETAILS OF LEAVE</strong></div>
              <div class="detail-head">In case of Vacation/Special Privilege Leave:</div>
              <div class="detail">${box(travel && where.location === 'within_ph')}Within the Philippines ${fill(travel && where.location === 'within_ph' ? where.location_detail : '')}</div>
              <div class="detail">${box(travel && where.location === 'abroad')}Abroad (Specify) ${fill(travel && where.location === 'abroad' ? where.location_detail : '')}</div>
              <div class="detail-head">In case of Sick Leave:</div>
              <div class="detail">${box(code === 'SL' && details.sick_setting === 'in_hospital')}In Hospital (Specify Illness) ${fill(code === 'SL' && details.sick_setting === 'in_hospital' ? details.illness : '')}</div>
              <div class="detail">${box(code === 'SL' && details.sick_setting === 'out_patient')}Out Patient (Specify Illness) ${fill(code === 'SL' && details.sick_setting === 'out_patient' ? details.illness : '')}</div>
              <div class="detail-head">In case of Special Leave Benefits for Women:</div>
              <div class="detail">(Specify Illness) ${fill(code === 'SLBW' ? details.illness : '')}</div>
              <div class="detail-head">In case of Study Leave:</div>
              <div class="detail">${box(code === 'STUDY' && details.study_purpose === 'masters')}Completion of Master's Degree</div>
              <div class="detail">${box(code === 'STUDY' && details.study_purpose === 'bar_board')}BAR/Board Examination Review</div>
              <div class="detail-head">Other purpose:</div>
              <div class="detail">${box(code === 'MONETIZATION')}Monetization of Leave Credits</div>
              <div class="detail">${box(code === 'TERMINAL')}Terminal Leave</div>
            </td>
          </tr></table>
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:0">
          <table><colgroup><col style="width:56%"/><col style="width:44%"/></colgroup><tr>
            <td style="border-width:0 0.8pt 0 0">
              <div class="label"><strong>6.C&nbsp; NUMBER OF WORKING DAYS APPLIED FOR</strong></div>
              <div class="detail">${fill(daysText(app))}</div>
              <div class="label" style="margin:1.2mm 0 0 4mm">INCLUSIVE DATES</div>
              <div class="detail">${fill(formatInclusiveDates(app.start_date, app.end_date))}</div>
            </td>
            <td style="border:0">
              <div class="label"><strong>6.D&nbsp; COMMUTATION</strong></div>
              <div class="detail">${box(app.commutation !== 'Requested')}Not Requested</div>
              <div class="detail">${box(app.commutation === 'Requested')}Requested</div>
              <div class="sign"><div class="line">(Signature of Applicant)</div></div>
            </td>
          </tr></table>
        </td>
      </tr>
      <tr><td colspan="2" class="bar">7.&nbsp; DETAILS OF ACTION ON APPLICATION</td></tr>
      <tr>
        <td colspan="2" style="padding:0">
          <table><colgroup><col style="width:56%"/><col style="width:44%"/></colgroup><tr>
            <td style="border-width:0 0.8pt 0.8pt 0">
              <div class="label"><strong>7.A&nbsp; CERTIFICATION OF LEAVE CREDITS</strong></div>
              <div class="detail" style="justify-content:center">As of ${fill(decided && action ? formatLongDate(action.as_of_date) : '', 'wide')}</div>
              <table class="credits" style="width:86%;margin:1mm auto 0">
                <tr><td></td><td><strong>Vacation Leave</strong></td><td><strong>Sick Leave</strong></td></tr>
                <tr><td>Total Earned</td><td>${esc(decided && action ? credits(action.vl_earned) : '')}</td><td>${esc(decided && action ? credits(action.sl_earned) : '')}</td></tr>
                <tr><td>Less this application</td><td>${esc(decided && action ? credits(action.vl_less) : '')}</td><td>${esc(decided && action ? credits(action.sl_less) : '')}</td></tr>
                <tr><td>Balance</td><td>${esc(decided && action ? credits(action.vl_balance) : '')}</td><td>${esc(decided && action ? credits(action.sl_balance) : '')}</td></tr>
              </table>
              <div class="sign"><div class="line">(Authorized Officer)</div></div>
            </td>
            <td style="border-width:0 0 0.8pt 0">
              <div class="label"><strong>7.B&nbsp; RECOMMENDATION</strong></div>
              <div class="detail">${box(approved)}For approval</div>
              <div class="detail">${box(app.status === 'Rejected')}For disapproval due to ${fill(app.status === 'Rejected' ? action?.disapproval_reason : '')}</div>
              <div class="detail">${fill('')}</div>
              <div class="sign"><div class="line">(Authorized Officer)</div></div>
            </td>
          </tr><tr>
            <td style="border-width:0 0.8pt 0 0">
              <div class="label"><strong>7.C&nbsp; APPROVED FOR:</strong></div>
              <div class="detail">${fill(approved ? credits(action?.approved_days_with_pay) : '')} days with pay</div>
              <div class="detail">${fill(approved ? credits(action?.approved_days_without_pay) : '')} days without pay</div>
              <div class="detail">${fill(approved && Number(action?.approved_days_others) ? credits(action.approved_days_others) : '')} others (Specify) ${fill(approved ? action?.approved_days_others_specify : '')}</div>
            </td>
            <td style="border:0">
              <div class="label"><strong>7.D&nbsp; DISAPPROVED DUE TO:</strong></div>
              <div class="detail">${fill(app.status === 'Rejected' ? action?.disapproval_reason : '')}</div>
              <div class="detail">${fill('')}</div>
            </td>
          </tr><tr>
            <td colspan="2" style="border:0;padding-bottom:3mm"><div class="sign"><div class="line">(Authorized Official)</div></div></td>
          </tr></table>
        </td>
      </tr>
    </table>
    <div class="generated">${esc(app.leave_id)}${generated ? ` \u00b7 Generated from PCGG HRIS ${esc(generated)}` : ''}</div>
  </section>`
}

function pageTwo() {
  return `<section class="page instructions">
    <div class="form-no">Civil Service Form No. 6<br/>Revised 2020</div>
    <h2>INSTRUCTIONS AND REQUIREMENTS</h2>
    <p class="intro">Application for any type of leave shall be made on this Form and to be accomplished at least in duplicate with documentary requirements, as follows:</p>
    <div class="cols">
      ${INSTRUCTIONS.map(([title, items]) => `<h3>${esc(title)}</h3><ul>${items.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`).join('')}
    </div>
    <div class="note">* For leave of absence for thirty (30) calendar days or more and terminal leave, application shall be accompanied by a clearance from money, property and work-related accountabilities (pursuant to CSC Memorandum Circular No. 2, s. 1985).</div>
  </section>`
}

/**
 * Full HTML document for one leave application (2 A4 pages).
 * @param {object} app  leave application as returned by GET /api/leave
 * @param {{ generatedAt?: string, generatedBy?: string }} [meta]
 */
export function generateLeaveApplicationForm(app, meta = {}) {
  const generated = [meta.generatedAt, meta.generatedBy ? `by ${meta.generatedBy}` : ''].filter(Boolean).join(' ')
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>CS Form No. 6 ${esc(app.leave_id)}</title>
    <style>${STYLES}</style></head><body>${pageOne(app, generated)}${pageTwo()}</body></html>`
}
