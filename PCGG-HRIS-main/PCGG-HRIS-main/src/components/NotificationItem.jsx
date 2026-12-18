import { CATEGORY_LABELS, PRIORITY_LABELS, fullTime, priorityBadgeClass, relativeTime } from '../modules/notifications/notification-rules'

/**
 * One notification row, shared by the bell dropdown and the full page.
 * The title is the primary action (opens the linked page); read/unread and
 * dismiss are separate buttons with their own labels.
 */
export default function NotificationItem({ item, compact = false, onOpen, onToggleRead, onDismiss }) {
  const showPriority = item.priority === 'high' || item.priority === 'urgent'
  return (
    <li className={`notif-item${item.is_read ? '' : ' notif-item--unread'}${compact ? ' notif-item--compact' : ''} notif-item--${item.priority}`}>
      <span className="notif-item__dot" aria-hidden="true" />
      <div className="notif-item__body">
        <button type="button" className="notif-item__title" onClick={() => onOpen(item)}>
          <span className="notif-sr">{item.is_read ? "Read: " : "Unread: "}</span>{" "}{item.title}
        </button>
        <p className="notif-item__message">{item.message}</p>
        <p className="notif-item__meta">
          <span className="badge badge-default">{CATEGORY_LABELS[item.category] || item.category}</span>
          {showPriority && <span className={`badge ${priorityBadgeClass(item.priority)}`}>{PRIORITY_LABELS[item.priority]}</span>}
          <time dateTime={item.created_at} title={fullTime(item.created_at)}>{relativeTime(item.created_at)}</time>
        </p>
      </div>
      <div className="notif-item__actions">
        <button type="button" className="notif-icon-btn" onClick={() => onToggleRead(item, !item.is_read)}
          aria-label={item.is_read ? `Mark "${item.title}" as unread` : `Mark "${item.title}" as read`}
          title={item.is_read ? 'Mark as unread' : 'Mark as read'}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            {item.is_read ? <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></> : <path d="m5 12 5 5 9-10" />}
          </svg>
        </button>
        <button type="button" className="notif-icon-btn" onClick={() => onDismiss(item)}
          aria-label={`Dismiss "${item.title}"`} title="Dismiss">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
    </li>
  )
}
