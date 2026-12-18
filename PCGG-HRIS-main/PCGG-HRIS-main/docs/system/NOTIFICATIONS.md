# Notifications

In-app notification centre (bell in the top bar, page at `/notifications`). Added 2026-12-19. The API is in `docs/api/openapi.yaml` (`/notifications...`).

## How it works
1. A route finishes a business change (leave filed, overtime reviewed, announcement published...) and queues a domain event with `server/utils/request-events.js`. Queuing never fails the request.
2. The outbox relay delivers the event to `server/modules/communications/notification-events.js`, which decides who is told and writes one `notifications` row per recipient (`notification-service.js`). Events are delivered at least once; `uq_notifications_dedupe` keeps it to one row per recipient.
3. A database trigger sends the existing live-update signal (`notifications` topic, only to the recipient). The bell reloads; with live updates down it checks every 60 seconds while the tab is visible.
4. The relay runs unless `NOTIFICATIONS_ENABLED=false`. (`DOMAIN_OUTBOX_RELAY_ENABLED=true` still starts it too.)

Notifications are never deleted. "Dismiss" sets `dismissed_at`; the row stays on record.

## Roles
| Role | Receives | Can send |
|---|---|---|
| Regular Employee | Outcome of own leave, overtime, pass slip and DTR correction; requests filed or cancelled on their behalf; announcements for everyone or their department | No |
| Department Supervisor | Same personal items; pass slips filed by their department | No |
| Payroll Officer | Personal items; announcements | No |
| Finance / Auditor | Personal items; announcements | No |
| HR Administrator | Personal items; every request waiting for review (not their own, not ones they filed); cancellations by the filer; announcements | Broadcast |
| Super Administrator | Same as HR, except requests filed by a Super Administrator go to HR Administrators only | Broadcast |

## Event matrix
| Event | Recipients | Priority | Message |
|---|---|---|---|
| `request.{leave,overtime,pass_slip,dtr_correction}.filed` | Reviewers: HR Administrator + Super Administrator (HR Administrator only if filed by a Super Administrator or filer unknown); plus the employee's Department Supervisors for pass slips. Never the owner, the filer or the actor. | normal | "New <request> to review" |
| `...filed` by someone other than the owner | The employee | normal | "A <request> was filed for you" |
| `...reviewed` (Approved) | The employee | normal | "Your <request> was approved" (+ remarks) |
| `...reviewed` (Rejected) | The employee | **high** | "Your <request> was rejected" (+ remarks) |
| `...cancelled` by the employee | Reviewers (as above) | low | "<Request> cancelled" |
| `...cancelled` by someone else | The employee | **high** | "Your <request> was cancelled" |
| `announcement.published` | Everyone, or the target department; not the author; once per announcement however often it is re-saved | from the announcement (urgent / high / normal / low) | "Memorandum posted: <title>" |
| Manual broadcast (`POST /notifications/broadcast`) | Everyone, selected roles or one department | chosen by the sender | Sender's title and message; audited as `NOTIFICATION_BROADCAST` |

Not built yet: shift change requests (the page is retired), password-reset requests, PDS deadline reminders, per-user notification preferences (`notification_preferences` was left out), email delivery.

## Security
- Every route is behind `authenticate`; the recipient is always `req.user.emp_id`. Another person's id answers 404. Only HR Administrator / Super Administrator can broadcast (checked in the route and in the service).
- Links must be same-site paths (`/leave`); `https://...`, `//host` and backslashes are refused when sending (service + database CHECK) and ignored when clicking.
- Live-update signals carry the recipient id and no content; only that user's stream receives them.

## Verification
`cd server && npx jest modules/communications modules/events architecture`, `npx vitest run src/components/NotificationBell src/pages/notifications src/modules/notifications`, and the live checks listed in the 2026-12-19 hand-off (broadcast, role scoping, IDOR, outbox delivery, dedupe).
