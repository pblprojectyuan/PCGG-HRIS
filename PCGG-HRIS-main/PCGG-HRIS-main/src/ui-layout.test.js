import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`^\\s*${escaped}\\s*\\{([^}]+)\\}`, 'm'))
  expect(match, `Missing ${selector}`).not.toBeNull()
  return match[1]
}

describe('shared module layout', () => {
  test('uses available content width without a narrow centered cap or zoom scaling', () => {
    expect(rule('.main-content')).toContain('min-width: 0')
    expect(rule('.page-content')).toContain('width: 100%')
    expect(rule('.page-content')).toContain('max-width: none')
    expect(rule('.page-content')).toContain('padding: 24px clamp(16px, 2vw, 32px)')
    expect(css).not.toMatch(/(?:^|[;{])\s*zoom\s*:/)
  })

  test('gives profile fields wider responsive tracks without forcing overflow', () => {
    expect(rule('.info-grid')).toContain('minmax(min(100%, 280px), 1fr)')
    expect(rule('.info-grid > .info-item')).toContain('overflow-wrap: anywhere')
  })

  test('preserves typography and official print sizing', () => {
    expect(rule('body')).toContain('font-size: 14px')
    expect(rule('.info-item p')).toContain('font-size: 14px')
    expect(rule('td')).toContain('font-size: 13px')
    // Compact on-screen table cells (commit 503d7bc "Make data tables more compact").
    expect(css).toMatch(/@media screen\s*\{\s*th,\s*td\s*\{\s*padding: 6px 10px/)
    expect(rule('.dtr-print *')).toContain('font-size: 8px')
    expect(rule('.payslip-print *')).toContain('font-size: 7.5px')
  })

  test('provides screen-only mobile layouts, touch targets, and safe dynamic viewport modals', () => {
    expect(css).toContain('@media screen and (max-width: 1023px)')
    expect(css).toContain('@media screen and (pointer: coarse)')
    expect(css).toContain('min-height: 44px')
    expect(css).toContain('max-height: calc(100dvh - 16px)')
    expect(css).toContain('prefers-reduced-motion: reduce')
    expect(rule('.table-wrapper')).toContain('max-width: 100%')
    expect(rule('.table-wrapper')).toContain('overflow-x: auto')
    expect(rule('.login-page')).toContain('min-height: 100dvh')
  })
})
