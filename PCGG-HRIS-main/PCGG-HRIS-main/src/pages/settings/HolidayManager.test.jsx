// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import HolidayManager from './HolidayManager'
import { apiGet, apiPost, apiPut } from '../../utils/api'

const { showError } = vi.hoisted(() => ({ showError: vi.fn() }))
vi.mock('../../utils/api', () => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }))
vi.mock('../../components/PageGuide', () => ({ default: () => null }))
vi.mock('../../components/AppModals', () => ({
  useModal: () => ({ modal: null, showError, showConfirm: vi.fn() }),
}))

beforeEach(() => {
  vi.resetAllMocks()
  apiGet.mockResolvedValue([])
})
afterEach(cleanup)

async function openNewHoliday() {
  render(<HolidayManager />)
  fireEvent.click(await screen.findByRole('button', { name: '+ Add Holiday' }))
}

function fillHoliday() {
  const year = new Date().getFullYear()
  fireEvent.change(screen.getByLabelText('Holiday Date *'), { target: { value: `${year}-12-25` } })
  fireEvent.change(screen.getByLabelText('Holiday Name *'), { target: { value: '  Test Holiday  ' } })
  fireEvent.change(screen.getByLabelText('Holiday Type *'), { target: { value: 'Local Holiday' } })
  return year
}

describe('holiday modal', () => {
  test('has scoped layout styling and groups the checkbox with its label', async () => {
    await openNewHoliday()
    const checkbox = screen.getByRole('checkbox', { name: 'Nationwide' })
    expect(checkbox.closest('label').className).toBe('holiday-nationwide-label')
    expect(checkbox.closest('.holiday-modal')).toBeTruthy()
    expect(screen.getByLabelText('Description (optional)').required).toBe(false)
    expect(screen.getByLabelText('Holiday Date *').value).toBe('')
    expect(screen.getByLabelText('Holiday Type *').value).toBe('')
  })

  async function openNewSuspension() {
    render(<HolidayManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'Work Suspensions', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: '+ Add Suspension' }))
  }

  function fillSuspension() {
    const year = Number(screen.getByLabelText('Suspension Date *').min.slice(0, 4))
    fireEvent.change(screen.getByLabelText('Suspension Date *'), { target: { value: `${year}-10-23` } })
    fireEvent.change(screen.getByLabelText('Suspension Type *'), { target: { value: 'Weather' } })
    fireEvent.change(screen.getByLabelText('Reason *'), { target: { value: '  Heavy rain  ' } })
    fireEvent.change(screen.getByLabelText('Affected Areas *'), { target: { value: '  Metro Manila  ' } })
    return year
  }

  describe('work suspension modal', () => {
    test('requires all four fields and starts with an explicit type placeholder', async () => {
      await openNewSuspension()
      const fields = ['Suspension Date *', 'Suspension Type *', 'Reason *', 'Affected Areas *']
      for (const label of fields) expect(screen.getByLabelText(label).required).toBe(true)
      expect(screen.getByLabelText('Suspension Type *').value).toBe('')
      expect(screen.getByLabelText('Suspension Date *').closest('.calendar-modal')).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: 'Create Suspension' }))
      expect(screen.getAllByRole('alert')).toHaveLength(4)
      expect(screen.getByText('Suspension date is required.')).toBeTruthy()
      expect(screen.getByText('Please select a suspension type.')).toBeTruthy()
      expect(screen.getByText('Reason is required.')).toBeTruthy()
      expect(screen.getByText('Affected areas are required.')).toBeTruthy()
      for (const label of fields) expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true')
      expect(apiPost).not.toHaveBeenCalled()
    })

    test.each([
      ['Reason *', 'Reason is required.'],
      ['Affected Areas *', 'Affected areas are required.'],
    ])('rejects whitespace-only %s before calling the API', async (label, message) => {
      await openNewSuspension()
      fillSuspension()
      fireEvent.change(screen.getByLabelText(label), { target: { value: '   ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Create Suspension' }))
      expect(screen.getByText(message)).toBeTruthy()
      expect(apiPost).not.toHaveBeenCalled()
    })

    test('requires a type selection even when the other fields are complete', async () => {
      await openNewSuspension()
      fillSuspension()
      fireEvent.change(screen.getByLabelText('Suspension Type *'), { target: { value: '' } })
      fireEvent.click(screen.getByRole('button', { name: 'Create Suspension' }))
      expect(screen.getByText('Please select a suspension type.')).toBeTruthy()
      expect(apiPost).not.toHaveBeenCalled()
    })

    test('rejects dates outside the selected suspension year', async () => {
      render(<HolidayManager />)
      fireEvent.click(await screen.findByRole('button', { name: 'Work Suspensions', exact: true }))
      const year = new Date().getFullYear() - 1
      fireEvent.change(await screen.findByRole('combobox', { name: 'Year' }), { target: { value: String(year) } })
      fireEvent.click(await screen.findByRole('button', { name: '+ Add Suspension' }))
      expect(fillSuspension()).toBe(year)
      expect(screen.getByLabelText('Suspension Date *').max).toBe(`${year}-12-31`)
      fireEvent.change(screen.getByLabelText('Suspension Date *'), { target: { value: `${year + 1}-01-01` } })
      fireEvent.click(screen.getByRole('button', { name: 'Create Suspension' }))
      expect(screen.getByText(`Choose a date within ${year}.`)).toBeTruthy()
      expect(apiPost).not.toHaveBeenCalled()
    })

    test('posts complete, trimmed data and returns to the suspension list', async () => {
      apiPost.mockResolvedValueOnce({ id: 10 })
      await openNewSuspension()
      const year = fillSuspension()
      fireEvent.click(screen.getByRole('button', { name: 'Create Suspension' }))
      await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/holidays/suspensions', {
        suspension_date: `${year}-10-23`,
        suspension_type: 'Weather',
        reason: 'Heavy rain',
        affected_areas: 'Metro Manila',
      }))
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Add Work Suspension' })).toBeNull())
      expect(apiGet).toHaveBeenLastCalledWith(`/holidays/suspensions?year=${year}`)
      expect(showError).not.toHaveBeenCalled()
    })

    test('clears an inline error when its field is corrected', async () => {
      await openNewSuspension()
      fireEvent.click(screen.getByRole('button', { name: 'Create Suspension' }))
      fireEvent.change(screen.getByLabelText('Reason *'), { target: { value: 'Heavy rain' } })
      expect(screen.queryByText('Reason is required.')).toBeNull()
      expect(screen.getByLabelText('Reason *').getAttribute('aria-invalid')).toBe('false')
    })

    test('retains input and surfaces API failures instead of closing the form', async () => {
      apiPost.mockRejectedValueOnce(new Error('Unable to save suspension. Please retry.'))
      await openNewSuspension()
      fillSuspension()
      fireEvent.click(screen.getByRole('button', { name: 'Create Suspension' }))
      await waitFor(() => expect(showError).toHaveBeenCalledWith('Unable to save suspension. Please retry.'))
      expect(screen.getByLabelText('Reason *').value).toBe('  Heavy rain  ')
      expect(screen.getByLabelText('Affected Areas *').value).toBe('  Metro Manila  ')
      expect(screen.getByRole('heading', { name: 'Add Work Suspension' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Create Suspension' }).disabled).toBe(false)
    })
  })

  test('shows inline required messages and does not submit an empty form', async () => {
    await openNewHoliday()
    fireEvent.click(screen.getByRole('button', { name: 'Create Holiday' }))

    expect(screen.getByText('Holiday date is required.')).toBeTruthy()
    expect(screen.getByText('Holiday name is required.')).toBeTruthy()
    expect(screen.getByText('Please select a holiday type.')).toBeTruthy()
    expect(screen.getAllByRole('alert')).toHaveLength(3)
    expect(screen.getByLabelText('Holiday Name *').getAttribute('aria-invalid')).toBe('true')
    expect(apiPost).not.toHaveBeenCalled()
  })

  test('rejects a whitespace-only holiday name', async () => {
    await openNewHoliday()
    fillHoliday()
    fireEvent.change(screen.getByLabelText('Holiday Name *'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Holiday' }))
    expect(screen.getByText('Holiday name is required.')).toBeTruthy()
    expect(apiPost).not.toHaveBeenCalled()
  })

  test('keeps the selected-year constraint when submitting programmatically', async () => {
    await openNewHoliday()
    const year = fillHoliday()
    fireEvent.change(screen.getByLabelText('Holiday Date *'), { target: { value: `${year + 1}-01-01` } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Holiday' }))
    expect(screen.getByText(`Choose a date within ${year}.`)).toBeTruthy()
    expect(apiPost).not.toHaveBeenCalled()
  })

  test('allows local scope and no description, trimming the name before POST', async () => {
    apiPost.mockResolvedValueOnce({ id: 5 })
    await openNewHoliday()
    const year = fillHoliday()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Nationwide' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create Holiday' }))

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/holidays', {
      holiday_date: `${year}-12-25`,
      holiday_name: 'Test Holiday',
      holiday_type: 'Local Holiday',
      is_nationwide: false,
      description: null,
    }))
    expect(showError).not.toHaveBeenCalled()
  })

  test('clears an inline error after the field is corrected', async () => {
    await openNewHoliday()
    fireEvent.click(screen.getByRole('button', { name: 'Create Holiday' }))
    fireEvent.change(screen.getByLabelText('Holiday Name *'), { target: { value: 'Corrected' } })
    expect(screen.queryByText('Holiday name is required.')).toBeNull()
    expect(screen.getByLabelText('Holiday Name *').getAttribute('aria-invalid')).toBe('false')
  })

  test('retains existing holiday values for editing and supports clearing description', async () => {
    const year = new Date().getFullYear()
    apiGet.mockResolvedValueOnce([{
      id: 5, holiday_date: `${year}-12-25`, holiday_name: 'Test Holiday',
      holiday_type: 'Local Holiday', is_nationwide: false, description: 'Old note',
    }])
    apiPut.mockResolvedValueOnce({ id: 5 })
    render(<HolidayManager />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Holiday Date *').value).toBe(`${year}-12-25`)
    fireEvent.change(screen.getByLabelText('Description (optional)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update Holiday' }))

    await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/holidays/5', expect.objectContaining({
      description: null, is_nationwide: false,
    })))
  })

  test('keeps duplicate-date feedback without treating it as a successful save', async () => {
    apiPost.mockRejectedValueOnce(new Error('A holiday already exists on this date.'))
    await openNewHoliday()
    fillHoliday()
    fireEvent.click(screen.getByRole('button', { name: 'Create Holiday' }))

    await waitFor(() => expect(showError).toHaveBeenCalledWith(
      expect.stringContaining('Each date can only have one holiday.'),
      'Duplicate Holiday Date',
    ))
    expect(screen.getByRole('heading', { name: 'Add New Holiday' })).toBeTruthy()
  })
})
