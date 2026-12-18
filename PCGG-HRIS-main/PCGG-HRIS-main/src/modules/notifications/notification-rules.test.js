import { describe, expect, test } from 'vitest'
import { badgeText, priorityBadgeClass, relativeTime, safeInternalPath } from './notification-rules'

describe('notification rules', () => {
  const now = Date.parse('2026-12-19T12:00:00Z')
  test('relative time', () => {
    expect(relativeTime('2026-12-19T11:59:40Z', now)).toBe('just now')
    expect(relativeTime('2026-12-19T11:58:00Z', now)).toBe('2m ago')
    expect(relativeTime('2026-12-19T09:00:00Z', now)).toBe('3h ago')
    expect(relativeTime('2026-12-14T12:00:00Z', now)).toBe('5d ago')
    expect(relativeTime('2026-12-19T12:00:30Z', now)).toBe('just now')
    expect(relativeTime('not a date', now)).toBe('')
  })
  test('only in-app links are followed', () => {
    expect(safeInternalPath('/leave')).toBe('/leave')
    for (const bad of ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/a\\b', null, undefined]) {
      expect(safeInternalPath(bad)).toBeNull()
    }
  })
  test('badge text and priority styling', () => {
    expect(badgeText(7)).toBe('7')
    expect(badgeText(250)).toBe('99+')
    expect(priorityBadgeClass('urgent')).toBe('badge-danger')
    expect(priorityBadgeClass('high')).toBe('badge-warning')
    expect(priorityBadgeClass('normal')).toBe('badge-info')
  })
})
