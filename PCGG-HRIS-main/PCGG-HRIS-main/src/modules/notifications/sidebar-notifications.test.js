import { expect, test } from 'vitest'
import { adjustUnreadModules, mapNotificationToSidebarKey, rollupUnread, sidebarRoutes, unreadByModule, unreadLabel } from './sidebar-notifications'

const routes = ['/dashboard', '/announcements', '/employees', '/licenses', '/licenses/reference-data', '/training', '/leave', '/overtime', '/pass-slips', '/dtr-corrections']

test('a notification maps to the sidebar route its link points at, then to its category home', () => {
  expect(mapNotificationToSidebarKey({ category: 'leave', action_url: '/leave' }, routes)).toBe('/leave')
  expect(mapNotificationToSidebarKey({ category: 'system', action_url: '/licenses/42?tab=docs' }, routes)).toBe('/licenses')
  expect(mapNotificationToSidebarKey({ category: 'system', action_url: '/licenses/reference-data' }, routes)).toBe('/licenses/reference-data')
  expect(mapNotificationToSidebarKey({ category: 'overtime', action_url: null }, routes)).toBe('/overtime')
  expect(mapNotificationToSidebarKey({ category: 'pass_slip', action_url: '/somewhere-hidden' }, routes)).toBe('/pass-slips')
  // Security notices live in the profile menu: bell only.
  expect(mapNotificationToSidebarKey({ category: 'security', action_url: '/account/security' }, routes)).toBeNull()
  // A module the role cannot see gets no dot.
  expect(mapNotificationToSidebarKey({ category: 'leave', action_url: '/leave' }, ['/dashboard'])).toBeNull()
  expect(mapNotificationToSidebarKey({ category: 'system', action_url: '//evil.example' }, routes)).toBeNull()
})

test('unread groups add up per module and parents roll up their children', () => {
  const counts = unreadByModule([
    { category: 'leave', action_url: '/leave', count: 2 },
    { category: 'leave', action_url: null, count: 1 },
    { category: 'system', action_url: '/licenses/7', count: 3 },
    { category: 'system', action_url: '/training', count: 1 },
    { category: 'security', action_url: '/account/security', count: 5 },
  ], routes)
  expect(counts).toEqual({ '/leave': 3, '/licenses': 3, '/training': 1 })
  const employees = { to: '/employees', children: [{ to: '/licenses', children: [{ to: '/licenses/reference-data' }] }, { to: '/training' }] }
  expect(rollupUnread(employees, counts)).toBe(4)
})

test('routes come from the role-filtered nav, and optimistic reads adjust the groups', () => {
  expect(sidebarRoutes([{ links: [{ to: '/a', children: [{ to: '/b' }, { to: '/c', retired: true }] }, { to: '/a' }] }])).toEqual(['/a', '/b'])
  const groups = [{ category: 'leave', action_url: '/leave', count: 2 }]
  expect(adjustUnreadModules(groups, { category: 'leave', action_url: '/leave' }, -1)).toEqual([{ category: 'leave', action_url: '/leave', count: 1 }])
  expect(adjustUnreadModules([{ category: 'leave', action_url: '/leave', count: 1 }], { category: 'leave', action_url: '/leave' }, -1)).toEqual([])
  expect(adjustUnreadModules([], { category: 'overtime', action_url: '/overtime' }, 1)).toEqual([{ category: 'overtime', action_url: '/overtime', count: 1 }])
  expect(unreadLabel(1)).toBe('1 unread notification')
  expect(unreadLabel(3)).toBe('3 unread notifications')
})
