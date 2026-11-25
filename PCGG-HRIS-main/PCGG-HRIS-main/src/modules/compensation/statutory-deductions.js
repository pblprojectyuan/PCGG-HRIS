const CONTRIBUTION_RATES = {
  sss: {
    brackets: [
      { max: 4250, ee: 180, er: 400 },
      { max: 4750, ee: 202.50, er: 450 },
      { max: 5250, ee: 225, er: 500 },
      { max: 5750, ee: 247.50, er: 550 },
      { max: 6250, ee: 270, er: 600 },
      { max: 6750, ee: 292.50, er: 650 },
      { max: 7250, ee: 315, er: 700 },
      { max: 7750, ee: 337.50, er: 750 },
      { max: 8250, ee: 360, er: 800 },
      { max: 8750, ee: 382.50, er: 850 },
      { max: 9250, ee: 405, er: 900 },
      { max: 9750, ee: 427.50, er: 950 },
      { max: 10250, ee: 450, er: 1000 },
      { max: 10750, ee: 472.50, er: 1050 },
      { max: 11250, ee: 495, er: 1100 },
      { max: 11750, ee: 517.50, er: 1150 },
      { max: 12250, ee: 540, er: 1200 },
      { max: 12750, ee: 562.50, er: 1250 },
      { max: 13250, ee: 585, er: 1300 },
      { max: 13750, ee: 607.50, er: 1350 },
      { max: 14250, ee: 630, er: 1400 },
      { max: 14750, ee: 652.50, er: 1450 },
      { max: 15250, ee: 675, er: 1500 },
      { max: 15750, ee: 697.50, er: 1550 },
      { max: 16250, ee: 720, er: 1600 },
      { max: 16750, ee: 742.50, er: 1650 },
      { max: 17250, ee: 765, er: 1700 },
      { max: 17750, ee: 787.50, er: 1750 },
      { max: 18250, ee: 810, er: 1800 },
      { max: 18750, ee: 832.50, er: 1850 },
      { max: 19250, ee: 855, er: 1900 },
      { max: 19750, ee: 877.50, er: 1950 },
      { max: Infinity, ee: 900, er: 2000 }
    ]
  },
}

// Deduction-type codes that carry the editable statutory rates (Payroll >
// Deduction Types). The defaults below apply when a code is not configured.
export const STATUTORY_DEDUCTION_CODES = { gsis: 'GSIS', philhealth: 'PHIC', pagibig: 'HDMF' }

export const DEFAULT_STATUTORY_RULES = {
  gsis: { enabled: true, method: 'PERCENTAGE_BASIC', rate: 9 },
  philhealth: { enabled: true, method: 'PERCENTAGE_BASIC', rate: 2.5 },
  pagibig: { enabled: true, method: 'FIXED', fixed_amount: 100 },
}

const round2 = value => Math.round(value * 100) / 100

// GSIS covers regular government personnel; Job Order / Contract of Service
// workers are covered by SSS instead.
export function isJobOrderType(employeeType) {
  return /job order|contract of service/i.test(String(employeeType || ''))
}

/**
 * Builds statutory rules from the deduction types list. Without a list (for
 * example when it could not be loaded) the defaults apply. A configured type
 * that is deactivated switches that contribution off.
 */
export function resolveStatutoryRules(deductionTypes) {
  if (!Array.isArray(deductionTypes)) return DEFAULT_STATUTORY_RULES
  const rules = {}
  for (const [key, code] of Object.entries(STATUTORY_DEDUCTION_CODES)) {
    const type = deductionTypes.find(item => item.deduction_code === code)
    const fallback = DEFAULT_STATUTORY_RULES[key]
    if (!type) {
      rules[key] = fallback
      continue
    }
    rules[key] = {
      enabled: type.is_active !== false,
      method: type.calculation_method === 'FIXED' ? 'FIXED' : 'PERCENTAGE_BASIC',
      rate: type.rate == null ? fallback.rate : parseFloat(type.rate),
      fixed_amount: type.fixed_amount == null ? fallback.fixed_amount : parseFloat(type.fixed_amount),
    }
  }
  return rules
}

// Monthly contribution for one rule; fixed amounts do not depend on salary.
function monthlyContribution(rule, monthlySalary) {
  if (!rule?.enabled) return 0
  if (rule.method === 'FIXED') return round2(parseFloat(rule.fixed_amount || 0))
  return round2((monthlySalary * parseFloat(rule.rate || 0)) / 100)
}

const TAX_BRACKETS = [
  { max: 250000, rate: 0, base: 0 },
  { max: 400000, rate: 0.15, base: 0 },
  { max: 800000, rate: 0.20, base: 22500 },
  { max: 2000000, rate: 0.25, base: 102500 },
  { max: 8000000, rate: 0.30, base: 402500 },
  { max: Infinity, rate: 0.35, base: 2202500 }
]

/**
 * Calculate SSS contribution based on monthly salary (Job Order workers)
 */
export function calculateSSS(monthlySalary) {
  const bracket = CONTRIBUTION_RATES.sss.brackets.find(b => monthlySalary <= b.max)
  return bracket ? bracket.ee : 900
}

/**
 * Monthly GSIS Life & Retirement contribution (default 9% of monthly basic)
 */
export function calculateGSIS(monthlySalary, rule = DEFAULT_STATUTORY_RULES.gsis) {
  return monthlyContribution(rule, monthlySalary)
}

/**
 * Monthly PhilHealth contribution (default 2.5% of monthly basic)
 */
export function calculatePhilHealth(monthlySalary, rule = DEFAULT_STATUTORY_RULES.philhealth) {
  return monthlyContribution(rule, monthlySalary)
}

/**
 * Monthly Pag-IBIG contribution (default fixed P100)
 */
export function calculatePagIBIG(monthlySalary, rule = DEFAULT_STATUTORY_RULES.pagibig) {
  return monthlyContribution(rule, monthlySalary)
}

/**
 * Calculate withholding tax (semi-monthly)
 */
export function calculateWithholdingTax(annualTaxableIncome) {
  const bracket = TAX_BRACKETS.find(b => annualTaxableIncome <= b.max)
  if (!bracket) return 0

  const excess = annualTaxableIncome - (TAX_BRACKETS[TAX_BRACKETS.indexOf(bracket) - 1]?.max || 0)
  const tax = bracket.base + (excess * bracket.rate)

  // Return semi-monthly (divide by 24)
  return Math.round(tax / 24)
}

// Monthly contributions are taken evenly across the two semi-monthly cut-offs.
export function calculateStatutoryDeductions(monthlySalary, { employeeType, rules = DEFAULT_STATUTORY_RULES } = {}) {
  const jobOrder = isJobOrderType(employeeType)
  const half = amount => round2(amount / 2)
  return {
    gsis: jobOrder ? 0 : half(calculateGSIS(monthlySalary, rules.gsis)),
    sss: jobOrder ? half(calculateSSS(monthlySalary)) : 0,
    philhealth: half(calculatePhilHealth(monthlySalary, rules.philhealth)),
    pagibig: half(calculatePagIBIG(monthlySalary, rules.pagibig)),
  }
}
