/**
 * Notification -> sidebar item mapping (pure functions; no fetching here).
 *
 * The server sends unread counts grouped by { category, action_url }
 * (GET /notifications -> unread_modules). Each group is assigned to the
 * sidebar route that best matches its link; if the link matches nothing the
 * user can see, the category's home module is used. Groups that still match
 * nothing (e.g. security notices) stay on the bell only.
 */

// Category -> the module that owns it (see server notification-events.js).
export const CATEGORY_HOME = {
  leave: '/leave',
  overtime: '/overtime',
  pass_slip: '/pass-slips',
  dtr_correction: '/dtr-corrections',
  announcement: '/announcements',
  security: null,   // account security lives in the profile menu, not the sidebar
  system: null,     // system notices are placed by their link only
}

function pathOf(url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return null
  return url.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
}

/**
 * Sidebar route for one notification (or unread group).
 * @param {{ category?: string, action_url?: string|null }} notification
 * @param {string[]} routes  the sidebar routes this user can see
 * @returns {string|null}
 */
export function mapNotificationToSidebarKey(notification, routes) {
  const path = pathOf(notification?.action_url)
  if (path) {
    if (routes.includes(path)) return path
    // Longest visible route the link sits under, e.g. /licenses/42 -> /licenses.
    const parent = routes
      .filter(route => route !== '/' && path.startsWith(`${route}/`))
      .sort((a, b) => b.length - a.length)[0]
    if (parent) return parent
  }
  const home = CATEGORY_HOME[notification?.category]
  return home && routes.includes(home) ? home : null
}

/**
 * Unread counts per sidebar route.
 * @param {{ category: string, action_url: string|null, count: number }[]} groups
 * @param {string[]} routes
 * @returns {Record<string, number>}
 */
export function unreadByModule(groups, routes) {
  const result = {}
  for (const group of groups || []) {
    const key = mapNotificationToSidebarKey(group, routes)
    const count = Number(group.count) || 0
    if (key && count > 0) result[key] = (result[key] || 0) + count
  }
  return result
}

/** A link's own unread count plus every nested child's (parent rollup). */
export function rollupUnread(link, counts) {
  if (!link) return 0
  const own = link.to ? counts[link.to] || 0 : 0
  return own + (link.children || []).reduce((sum, child) => sum + rollupUnread(child, counts), 0)
}

/** Every route in a (role-filtered) nav tree, for mapping. */
export function sidebarRoutes(sections) {
  const routes = []
  const walk = link => {
    if (link.to && !link.retired) routes.push(link.to)
    ;(link.children || []).forEach(walk)
  }
  sections.forEach(section => section.links.forEach(walk))
  return [...new Set(routes)]
}

/**
 * Keeps the grouped counts in step with an optimistic read/unread/dismiss
 * on one notification, so the sidebar updates before the server replies.
 */
export function adjustUnreadModules(groups, notification, delta) {
  if (!groups || !delta) return groups
  const url = notification.action_url || null
  let found = false
  const next = groups.map(group => {
    if (group.category !== notification.category || (group.action_url || null) !== url) return group
    found = true
    return { ...group, count: Math.max(0, group.count + delta) }
  })
  if (!found && delta > 0) next.push({ category: notification.category, action_url: url, count: delta })
  return next.filter(group => group.count > 0)
}

export function unreadLabel(count) {
  return count === 1 ? '1 unread notification' : `${count} unread notifications`
}
