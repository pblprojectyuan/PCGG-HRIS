// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import WorkforceDemographics from './WorkforceDemographics'
import { ThemeProvider, useTheme } from '../context/ThemeContext'

const charts = vi.hoisted(() => [])
vi.mock('react-chartjs-2', () => ({
  Line: props => { charts.push({ ...props, type: 'line' }); return <div data-testid="line" /> },
  Pie: props => { charts.push({ ...props, type: 'pie' }); return <div data-testid="pie" /> },
}))
afterEach(() => { cleanup(); charts.length = 0; vi.unstubAllGlobals(); localStorage.clear(); delete document.documentElement.dataset.theme })
function ThemeControls() {
  const { setTheme } = useTheme()
  return <>{['classic', 'soft', 'deep', 'dark'].map(theme =>
    <button key={theme} onClick={() => setTheme(theme)}>{theme}</button>)}</>
}
const open = (props = {}, controls = false) => render(<ThemeProvider>{controls && <ThemeControls />}<WorkforceDemographics
  gender={{ Female: 3, Male: 2 }} employment={{ Permanent: 10, Casual: 2, Contractual: 3 }}
  plantilla={{ Legal: 4, Unassigned: 1 }}
  employees={[{ status: 'Active', department: 'Legal', pds: { date_of_birth: '1990-01-01' } },
    { status: 'Active', department: 'Finance', pds: { date_of_birth: '1995-01-01' } }]} {...props} /></ThemeProvider>)

test('wave charts update their canvas colors when the appearance changes', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  open({}, true)
  const employmentChart = () => charts.filter(chart => chart.data.datasets.some(item => item.label === 'Permanent')).at(-1)
  const ageChart = () => charts.filter(chart => chart.options.indexAxis === 'x').at(-1)
  const classic = employmentChart().data.datasets[0].borderColor
  const classicPie = charts.find(chart => chart.type === 'pie').data.datasets[0].backgroundColor[0]
  for (const [theme, text, grid] of [
    ['soft', '#52657e', '#ccd7e6'],
    ['deep', '#4a5e79', '#becbde'],
    ['dark', '#a7b4c5', '#344253'],
  ]) {
    fireEvent.click(screen.getByRole('button', { name: theme }))
    expect(employmentChart().options.scales.y.ticks.color).toBe(text)
    expect(employmentChart().options.scales.y.grid.color).toBe(grid)
    expect(ageChart().options.scales.x.ticks.color).toBe(text)
    expect(ageChart().options.scales.x.grid.color).toBe(grid)
    expect(employmentChart().data.datasets[0].borderColor).not.toBe(classic)
  }
  expect(employmentChart().data.datasets[0].pointBackgroundColor).toBe('#161d27')
  expect(charts.filter(chart => chart.type === 'pie').at(-1).data.datasets[0].borderColor).toBe('#161d27')
  expect(charts.filter(chart => chart.type === 'pie').at(-1).options.plugins.workforcePieDepth.label).toBe('#a7b4c5')
  expect(charts.filter(chart => chart.type === 'pie').at(-1).data.datasets[0].backgroundColor[0]).not.toBe(classicPie)
  fireEvent.click(screen.getByRole('button', { name: 'classic' }))
  expect(employmentChart().data.datasets[0].borderColor).toBe(classic)
})

test('employment has one wave per type with true peak totals and mean/median references', () => {
  open()
  const employment = charts.find(chart => chart.data.datasets.some(item => item.label === 'Permanent'))
  expect(employment.type).toBe('line')
  expect(employment.data.datasets.map(row => Math.max(...row.data.map(point => point.y)))).toEqual([10, 2, 3, 5, 3])
  expect(employment.options.scales.x.display).toBe(false)
  expect(employment.options.scales.y.title.text).toBe('Employees')
  const tooltip = employment.options.plugins.tooltip.callbacks
  expect(tooltip.label({ datasetIndex: 0, dataset: employment.data.datasets[0], parsed: { y: .5 } }))
    .toBe('Permanent: 10 employees')
  const card = screen.getByRole('region', { name: 'Employment Status', exact: true })
  expect(within(card).getByText('Permanent', { selector: 'strong' })).toBeTruthy()
  expect(screen.queryByText('Civil Status')).toBeNull()
})

test('retains every department and plantilla category without slicing', () => {
  const counts = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Office ${i}`, i + 1]))
  open({ employees: Object.keys(counts).map(department => ({ status: 'Active', department, pds: { date_of_birth: '1990-01-01' } })), plantilla: counts })
  const pie = charts.find(chart => chart.type === 'pie' && chart.data.labels.includes('Office 11'))
  expect(pie.data.datasets[0].data.reduce((a, b) => a + b, 0)).toBe(78)
  const departmentWave = charts.find(chart => chart.type === 'line' && chart.options.scales.y.title.text === 'Employees'
    && chart.data.datasets.some(item => item.label === 'Office 11'))
  expect(departmentWave.data.datasets).toHaveLength(12)
  expect(departmentWave.options.scales.x.display).toBe(false)
  expect(departmentWave.data.datasets.reduce((sum, item) => sum + Math.max(...item.data.map(point => point.y)), 0)).toBe(12)
  expect(new Set(departmentWave.data.datasets.map(item => item.borderColor)).size).toBe(12)
})

test('age selector isolates one department without changing its colors or resetting axis limits', () => {
  open()
  const initial = charts.find(chart => chart.options.indexAxis === 'x')
  const legal = initial.data.datasets.find(item => item.label === 'Legal')
  const select = screen.getByRole('combobox', { name: 'Filter age chart by department' })
  fireEvent.change(select, { target: { value: 'Legal' } })
  const filtered = charts.filter(chart => chart.options.indexAxis === 'x').at(-1)
  expect(filtered.data.datasets).toHaveLength(1)
  expect(filtered.data.datasets[0].data).toEqual(legal.data)
  expect(filtered.data.datasets[0].borderColor).toBe(legal.borderColor)
  expect(filtered.options.scales.x.max).toBe(initial.options.scales.x.max)
  expect(filtered.options.scales.y.display).toBe(false)
  expect(filtered.options.scales.x.title.text).toBe('Age (years)')
  expect(filtered.options.scales.x.min).toBe(initial.options.scales.x.min)
  expect(filtered.options.scales.x.max).toBe(initial.options.scales.x.max)
  expect(filtered.data.datasets[0].data.some(point => point.statistic?.includes('Median'))).toBe(true)
  expect(filtered.data.datasets[0].data[0]).not.toHaveProperty('name')
  fireEvent.change(select, { target: { value: '' } })
  expect(charts.filter(chart => chart.options.indexAxis === 'x').at(-1).data.datasets).toHaveLength(2)
})

test('age chart tooltips and details show only department median and all modal ages', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 10, 11))
  try {
    open({ employees: [20, 20, 40, 40].map(age => ({
      first_name: 'Private name', emp_id: 'PRIVATE', status: 'Active', department: 'Legal',
      pds: { date_of_birth: `${2026 - age}-01-01` },
    })) })
    const ageChart = charts.find(chart => chart.options.indexAxis === 'x')
    const dataset = ageChart.data.datasets[0]
    expect(dataset.data.filter(point => point.statistic).map(point => point.x)).toEqual([20, 30, 40])
    expect(dataset.data.find(point => point.x === 30).y).toBe(1)
    expect(dataset.data.every((point, index) => !index || point.x > dataset.data[index - 1].x)).toBe(true)
    const tooltip = ageChart.options.plugins.tooltip.callbacks
    expect(tooltip.title([{ dataset }])).toBe('Legal')
    expect(tooltip.label({ dataset })).toEqual(['Median: 30 years', 'Mode: 20, 40 years'])
    const card = screen.getByRole('region', { name: 'Age Group Distribution', exact: true })
    expect(within(card).getByText('30 years')).toBeTruthy()
    expect(within(card).getByText('20, 40 years')).toBeTruthy()
    expect(within(card).queryByText(/Private name|PRIVATE/)).toBeNull()
  } finally { vi.useRealTimers() }
})

test('department totals include active employees without birth dates', () => {
  open({ employees: [
    { status: 'Active', department: 'Legal' }, { status: 'Active', department: 'Legal' },
    { status: 'Inactive', department: 'Legal' },
  ] })
  const total = charts.find(chart => chart.data.datasets.some(item => item.label === 'Legal'))
  expect(Math.max(...total.data.datasets[0].data.map(point => point.y))).toBe(2)
  expect(within(screen.getByRole('region', { name: 'Headcount by Department', exact: true })).getByText('2 employees')).toBeTruthy()
})

test('all three selectors list each department and filter independently with fresh fade containers', () => {
  open({
    employment: { Permanent: 2, Casual: 1, 'Co-Terminus': 1 },
    employees: [
      { status: 'Active', department: 'Legal', employee_type: 'Permanent', pds: { date_of_birth: '1990-01-01' } },
      { status: 'Active', department: 'Legal', employee_type: 'Casual', pds: { date_of_birth: '1995-01-01' } },
      { status: 'Active', department: 'Finance', employee_type: 'Permanent' },
      { status: 'Active', employee_type: 'Co-Terminus' },
      { status: 'Inactive', department: 'Inactive office' },
    ],
  })
  for (const select of screen.getAllByRole('combobox')) {
    expect(within(select).getAllByRole('option').map(option => option.value)).toEqual(['', 'Finance', 'Legal', 'No department'])
  }
  const headcount = screen.getByRole('region', { name: 'Headcount by Department', exact: true })
  const employment = screen.getByRole('region', { name: 'Employment Status', exact: true })
  const headChart = charts.find(chart => chart.data.datasets.some(item => item.label === 'Finance'))
  const legalColor = headChart.data.datasets.find(item => item.label === 'Legal').borderColor
  const previous = headcount.querySelector('.workforce-filter-result')
  fireEvent.change(within(headcount).getByRole('combobox'), { target: { value: 'Legal' } })
  expect(headcount.querySelector('.workforce-filter-result')).not.toBe(previous)
  let latest = charts.filter(chart => chart.type === 'line' && chart.options.scales.y.title?.text === 'Employees'
    && chart.data.datasets.some(item => item.label === 'Legal')).at(-1)
  expect(latest.data.datasets).toHaveLength(1)
  expect(latest.data.datasets[0].borderColor).toBe(legalColor)
  expect(Math.max(...latest.data.datasets[0].data.map(point => point.y))).toBe(2)
  fireEvent.change(within(employment).getByRole('combobox'), { target: { value: 'Legal' } })
  latest = charts.filter(chart => chart.data.datasets.some(item => item.label === 'Permanent')).at(-1)
  expect(latest.data.datasets.map(item => item.label)).toEqual(['Permanent', 'Casual', 'Mean', 'Median'])
  expect(latest.data.datasets.map(item => Math.max(...item.data.map(point => point.y)))).toEqual([1, 1, 1, 1])
  expect(within(headcount).getByRole('combobox').value).toBe('Legal')
  fireEvent.change(within(headcount).getByRole('combobox'), { target: { value: '' } })
  expect(within(headcount).getByText('Finance', { selector: 'span' })).toBeTruthy()
  expect(within(employment).getByRole('combobox').value).toBe('Legal')
})

test('pies use exploded slices and a local depth plugin, with accessible counts', () => {
  open()
  const pie = charts.find(chart => chart.type === 'pie')
  expect(pie.plugins[0].id).toBe('workforcePieDepth')
  expect(pie.data.datasets[0].offset).toEqual([18, 5])
  const card = screen.getByRole('region', { name: 'Gender Distribution', exact: true })
  expect(within(card).getByText('60.0%')).toBeTruthy()
})

test('pie slices and legend groups open a searchable summary of matching employees', () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  const employees = [
    { emp_id: 'E1', first_name: 'Ana', last_name: 'Reyes', status: 'Active', department: 'Legal', employee_type: 'Permanent', pds: { sex: 'Female' } },
    { emp_id: 'E2', first_name: 'Ben', last_name: 'Cruz', status: 'Active', department: 'Finance', employee_type: 'Casual', pds: { sex: 'Male' } },
    { emp_id: 'E3', first_name: 'Carl', last_name: 'Santos', status: 'Active', department: 'Legal', employee_type: 'Permanent', pds: { sex: 'Male' }, plantilla_id: 7, official_department_name: 'Legal' },
  ]
  render(<MemoryRouter><ThemeProvider><WorkforceDemographics gender={{ Female: 1, Male: 2 }} employment={{ Permanent: 2, Casual: 1 }}
    plantilla={{ 'No Plantilla Item': 2, Legal: 1 }} employees={employees} /></ThemeProvider></MemoryRouter>)
  const genderPie = charts.find(chart => chart.type === 'pie' && chart.data.labels.includes('Male'))
  act(() => genderPie.options.onClick({}, [{ index: 1 }]))
  let dialog = screen.getByRole('dialog', { name: 'Male' })
  expect(within(dialog).getByText('Ben Cruz')).toBeTruthy()
  expect(within(dialog).getByText('Carl Santos')).toBeTruthy()
  expect(within(dialog).queryByText('Ana Reyes')).toBeNull()
  expect(within(dialog).getByText('66.7%')).toBeTruthy()
  expect(within(dialog).getByRole('button', { name: 'Search Male employees' })).toBeTruthy()
  cleanup()
  charts.length = 0
  render(<MemoryRouter><ThemeProvider><WorkforceDemographics gender={{ Female: 1, Male: 2 }} employment={{ Permanent: 2, Casual: 1 }}
    plantilla={{ 'No Plantilla Item': 2, Legal: 1 }} employees={employees} /></ThemeProvider></MemoryRouter>)
  const plantilla = screen.getByRole('region', { name: 'Plantilla Distribution', exact: true })
  fireEvent.click(within(plantilla).getByRole('button', { name: /Show Legal details/ }))
  dialog = screen.getByRole('dialog', { name: 'Legal' })
  expect(within(dialog).getByText('Carl Santos')).toBeTruthy()
  expect(within(dialog).queryByText('Ben Cruz')).toBeNull()
})

test('empty distributions explain missing data and reduced motion disables chart animations', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  open({ gender: {}, employment: {}, plantilla: {}, employees: [] })
  expect(screen.getAllByText('No active employee data to display.')).toHaveLength(5)
  cleanup()
  open()
  charts.forEach(chart => expect(chart.options.animation).toBe(false))
})
