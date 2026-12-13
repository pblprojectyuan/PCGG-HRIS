// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import MotionEnhancer from './MotionEnhancer'
import { STAGGER_LIMIT } from './tokens'
import { useModal } from '../components/AppModals'

let reducedMotion
beforeEach(() => {
  reducedMotion = false
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reducedMotion })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const rows = count => Array.from({ length: count }, (_, index) => `<tr><td>Row ${index}</td></tr>`).join('')

async function insert(html) {
  const root = document.querySelector('.app-layout')
  await act(async () => { root.insertAdjacentHTML('beforeend', html) })
  return root
}

function renderShell() {
  return render(<div className="app-layout"><MotionEnhancer /></div>)
}

test('newly loaded table rows start hidden and settle in, capped to the first rows', async () => {
  renderShell()
  const root = await insert(`<table><tbody>${rows(STAGGER_LIMIT + 5)}</tbody></table>`)
  const all = [...root.querySelectorAll('tbody tr')]
  const animated = all.filter(row => row.style.opacity !== '')
  expect(animated).toHaveLength(STAGGER_LIMIT)
  expect(all.slice(STAGGER_LIMIT).every(row => row.style.opacity === '')).toBe(true)
  await waitFor(() => expect(Number(all[STAGGER_LIMIT - 1].style.opacity)).toBe(1))
})

test('printable documents and reduced-motion users are never animated', async () => {
  renderShell()
  const root = await insert(`<div class="dtr-print"><table><tbody>${rows(3)}</tbody></table></div>`)
  expect([...root.querySelectorAll('tr')].every(row => row.style.opacity === '')).toBe(true)

  cleanup()
  reducedMotion = true
  renderShell()
  const reduced = await insert(`<div class="card">Details</div><table><tbody>${rows(3)}</tbody></table>`)
  expect([...reduced.querySelectorAll('.card, tr')].every(node => node.style.opacity === '')).toBe(true)
})

function ModalHarness() {
  const { modal, showSuccess } = useModal()
  return <><button onClick={() => showSuccess('Saved')}>Save</button>{modal}</>
}

test('closing a shared modal hides it from assistive tech while it exits to its trigger', async () => {
  render(<ModalHarness />)
  fireEvent.click(screen.getByText('Save'))
  expect(screen.getByRole('heading', { name: /Success/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'OK' }))
  expect(screen.queryByRole('heading', { name: /Success/ })).toBeNull()
  await waitFor(() => expect(document.querySelector('.modal-overlay')).toBeNull())
})
