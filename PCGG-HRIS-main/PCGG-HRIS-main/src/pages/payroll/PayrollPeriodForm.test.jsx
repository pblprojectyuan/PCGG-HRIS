import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import PayrollPeriodForm from './PayrollPeriodForm'

describe('PayrollPeriodForm', () => {
  test('renders period controls, filters, quick ranges, and preview state', () => {
    const markup = renderToStaticMarkup(createElement(PayrollPeriodForm, {
      periodStart: '2026-10-01',
      periodEnd: '2026-10-15',
      filters: { plantilla_office: '2', employee_type: 'Permanent' },
      plantillaOffices: [['2', 'Human Resources']],
      employmentTypes: [{ id: 1, name: 'Permanent' }],
      generating: false,
      onPeriodStartChange: vi.fn(),
      onPeriodEndChange: vi.fn(),
      onFiltersChange: vi.fn(),
      onQuickPeriod: vi.fn(),
      onPreview: vi.fn(),
    }))

    expect(markup).toContain('Step 1: Select Payroll Period')
    expect(markup).toContain('Current Month (1-15)')
    expect(markup).toContain('2026-10-01')
    expect(markup).toContain('Human Resources')
    expect(markup).toContain('Permanent')
    expect(markup).toContain('Preview Payroll')
  })

  test('disables preview while required dates are missing or computing', () => {
    const markup = renderToStaticMarkup(createElement(PayrollPeriodForm, {
      periodStart: '',
      periodEnd: '',
      filters: { plantilla_office: '', employee_type: '' },
      plantillaOffices: [],
      employmentTypes: [],
      generating: true,
      onPeriodStartChange: vi.fn(),
      onPeriodEndChange: vi.fn(),
      onFiltersChange: vi.fn(),
      onQuickPeriod: vi.fn(),
      onPreview: vi.fn(),
    }))

    expect(markup).toContain('disabled=""')
    expect(markup).toContain('Computing...')
  })
})
