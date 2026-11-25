import { useState, useEffect } from 'react'
import { saveBlob } from '../../utils/download'
import { fileExtension } from '../../modules/compliance-records/document-rules'
import { apiGet, apiPost, apiPut, apiDelete, api, apiBlob } from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import PageGuide from '../../components/PageGuide'
import Pagination from '../../components/Pagination'
import { useModal } from '../../components/AppModals'
import { todayManila as todayISO } from '../../utils/dates'
import { LIVE_REFRESH_EVENT, isLiveRefreshConnected } from '../../utils/live-refresh-events'

// ── Constants ─────────────────────────────────────────────────────────────────

const TYPE_META = {
  Announcement: { icon: 'megaphone', badgeClass: 'badge badge-info' },
  Memorandum:   { icon: 'file-text', badgeClass: 'badge badge-default' },
  Circular:     { icon: 'refresh-cw', badgeClass: 'badge badge-success' },
  Order:        { icon: 'clipboard', badgeClass: 'badge badge-warning' },
}

function formatDateTime(d) {
  if (!d) return '—'
  return d.replace('T', ' ').substring(0, 16)
}

function formatDate(d) {
  if (!d) return '—'
  return d.split('T')[0]
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

// ── Main Component ────────────────────────────────────────────────────────────

export default function AnnouncementBoard() {
  const { isHR } = useAuth()
  const { modal, showError, showConfirm } = useModal()

  const [announcements, setAnnouncements] = useState([])
  const [departments, setDepartments] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [departmentError, setDepartmentError] = useState('')
  const [reload, setReload] = useState(0)
  const [filterType, setFilterType] = useState('')
  const [filterPublished, setFilterPublished] = useState('')
  const [selected, setSelected] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(10)

  const hrUser = isHR()

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    const loadDepartments = async () => {
      if (cancelled || inFlight) return
      inFlight = true
      try {
        const data = await apiGet('/departments')
        if (!cancelled) {
          setDepartments(data)
          setDepartmentError('')
        }
      } catch (error) {
        console.error('Department refresh failed:', error)
        if (!cancelled) setDepartmentError('Departments could not be refreshed. Automatic updates will retry.')
      } finally {
        inFlight = false
      }
    }
    loadDepartments()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadDepartments()
    }, 60000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [reload])

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    let pending = false
    let lastLoad = 0
    let failed = false
    const load = async (queue = false) => {
      if (cancelled) return
      if (inFlight) {
        if (queue === true) pending = true
        return
      }
      inFlight = true
      lastLoad = Date.now()
      try {
        const params = new URLSearchParams()
        if (filterType) params.append('type', filterType)
        if (hrUser && filterPublished !== '') params.append('published', filterPublished)
        const announcementsData = await apiGet(`/announcements?${params}`)
        if (cancelled) return
        setAnnouncements(announcementsData)
        setSelected(previous => previous ? announcementsData.find(item => item.id === previous.id) || null : null)
        setLoadError('')
        failed = false
      } catch (err) {
        failed = true
        console.error('Announcement refresh failed:', err)
        if (!cancelled) setLoadError('Announcements could not be refreshed. Automatic updates will retry.')
      } finally {
        inFlight = false
        if (!cancelled) setLoading(false)
        if (pending && !cancelled) {
          pending = false
          load()
        }
      }
    }
    const loadVisible = () => { if (document.visibilityState === 'visible') load() }
    const onLiveUpdate = event => {
      if ((event.detail === '*' || event.detail === 'announcements') && document.visibilityState === 'visible') load(true)
    }
    load()
    const interval = setInterval(() => {
      if (!isLiveRefreshConnected() || failed || Date.now() - lastLoad >= 60000) loadVisible()
    }, 5000)
    document.addEventListener('visibilitychange', loadVisible)
    window.addEventListener(LIVE_REFRESH_EVENT, onLiveUpdate)
    return () => {
      cancelled = true
      clearInterval(interval)
      document.removeEventListener('visibilitychange', loadVisible)
      window.removeEventListener(LIVE_REFRESH_EVENT, onLiveUpdate)
    }
  }, [filterType, filterPublished, hrUser, reload])

  const loadAnnouncements = () => setReload(value => value + 1)

  const handleView = async (ann) => {
    setSelected(ann)
    // Mark as read
    if (!ann.user_read_at && ann.is_published) {
      try {
        await apiPost(`/announcements/${ann.id}/mark-read`)
        // Update local state
        ann.user_read_at = new Date().toISOString()
        setAnnouncements(prev => [...prev])
      } catch (err) {
        console.error('Failed to mark as read:', err)
      }
    }
  }

  const handleDelete = (ann) => {
    showConfirm({
      title: 'Delete Communication',
      message: `Delete "${ann.title}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/announcements/${ann.id}`)
          setAnnouncements(prev => prev.filter(a => a.id !== ann.id))
          if (selected?.id === ann.id) setSelected(null)
        } catch (err) {
          showError(err.message)
        }
      }
    })
  }

  // Filter announcements by search query
  const unreadCount = announcements.filter(a => !a.user_read_at && a.is_published).length

  const filteredAnnouncements = announcements.filter(ann => {
    if (!searchQuery) return true
    const query = searchQuery.toLowerCase()
    return (
      ann.title.toLowerCase().includes(query) ||
      ann.content.toLowerCase().includes(query) ||
      `${ann.author_first_name} ${ann.author_last_name}`.toLowerCase().includes(query)
    )
  })

  // Pagination
  const totalItems = filteredAnnouncements.length
  const totalPages = Math.ceil(totalItems / itemsPerPage)
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedAnnouncements = filteredAnnouncements.slice(startIndex, endIndex)

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, filterType, filterPublished])

  if (loading) return <div className="page-content"><p>Loading...</p></div>

  return (
    <>
      {modal}
      <PageGuide pageId="announcement-board" />
      {loadError && <p role="alert">{loadError} <button type="button" onClick={loadAnnouncements}>Retry</button></p>}
      {departmentError && <p role="alert">{departmentError} <button type="button" onClick={loadAnnouncements}>Retry</button></p>}

      <div className="page-header">
        <div className="page-header-left">
          <h2 style={{ color: '#0F2F4F' }}>
            Announcements & Communications
            {unreadCount > 0 && (
              <span className="badge badge-danger" style={{ marginLeft: 'var(--space-sm)', verticalAlign: 'middle' }}>
                {unreadCount} new
              </span>
            )}
          </h2>
          <p style={{ color: '#64748B' }}>Official announcements, memorandums, circulars, and orders</p>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
        <div className="card-body" style={{ padding: 'var(--space-md)' }}>
          <div className="filter-bar" style={{ justifyContent: 'space-between', gap: 'var(--space-md)' }}>
            {/* Left side: Type and Status filters */}
            <div className="filter-bar" style={{ flex: '1 1 260px', minWidth: 0 }}>
              <select className="filter-select" style={{ minWidth: 140 }} value={filterType} onChange={e => setFilterType(e.target.value)}>
                <option value="">All Types</option>
                <option value="Announcement">Announcements</option>
                <option value="Memorandum">Memorandums</option>
                <option value="Circular">Circulars</option>
                <option value="Order">Orders</option>
              </select>
              {hrUser && (
                <select className="filter-select" style={{ minWidth: 120 }} value={filterPublished} onChange={e => setFilterPublished(e.target.value)}>
                  <option value="">Status: All</option>
                  <option value="true">Published</option>
                  <option value="false">Drafts</option>
                </select>
              )}
            </div>
            
            {/* Right side: Search and New Communication button */}
            <div className="filter-bar" style={{ flex: '1 1 360px', minWidth: 0 }}>
              <div className="search-input">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search communications..."
                />
              </div>
              {hrUser && (
                <button
                  className="btn"
                  style={{
                    background: '#D9B12E',
                    color: '#0F2F4F',
                    fontWeight: 600,
                    border: 'none',
                    whiteSpace: 'nowrap'
                  }}
                  onClick={() => { setEditing(null); setShowForm(true) }}
                >
                  + New Communication
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* List */}
      {filteredAnnouncements.length === 0 ? (
        <div className="card">
          <div className="card-body" style={{ textAlign: 'center', padding: 'var(--space-xxxl)' }}>
            <p style={{ color: 'var(--text-muted)' }}>
              {searchQuery ? 'No announcements match your search.' : 'No announcements found.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="card">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)', padding: 'var(--space-md)' }}>
            {paginatedAnnouncements.map((ann, index) => {
            const meta = TYPE_META[ann.announcement_type] || TYPE_META.Announcement
            const isUnread = !ann.user_read_at && ann.is_published
            const isFeatured = index === 0 && !searchQuery && !filterType
            const reachPercent = hrUser ? Math.round((ann.read_count / (ann.target_count || 1)) * 100) : 0
            const hasAttachments = ann.attachments && ann.attachments.length > 0

            return (
              <div
                key={ann.id}
                className="card"
                style={{
                  padding: isFeatured ? 'var(--space-lg)' : 'var(--space-md)',
                  cursor: 'pointer',
                  borderLeft: isUnread ? '4px solid #D9B12E' : undefined,
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = 'var(--shadow-md)'
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = 'var(--shadow)'
                }}
                onClick={() => handleView(ann)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-md)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {/* Badges row */}
                    <div style={{ display: 'flex', gap: 'var(--space-xs)', marginBottom: 'var(--space-sm)', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="badge badge-info">
                        {ann.announcement_type.toUpperCase()}
                      </span>
                      {ann.priority !== 'Normal' && (
                        <span className={ann.priority === 'Urgent' ? 'badge badge-danger' : 'badge badge-warning'}>
                          {ann.priority.toUpperCase()}
                        </span>
                      )}
                      {!ann.is_published ? (
                        <span className="badge badge-default">Draft</span>
                      ) : (
                        <span className="badge badge-success">Published</span>
                      )}
                      {isUnread && (
                        <span style={{ background: '#D9B12E', color: '#0F2F4F', padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 700 }}>
                          NEW
                        </span>
                      )}
                      {hasAttachments && (
                        <span className="badge badge-default">
                          {ann.attachments.length} file{ann.attachments.length > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>

                    {/* Title */}
                    <div style={{
                      fontWeight: isUnread ? 700 : 600,
                      fontSize: isFeatured ? 18 : 15,
                      marginBottom: 'var(--space-xs)',
                      color: 'var(--text)',
                      lineHeight: 1.3,
                      letterSpacing: '-0.01em'
                    }}>
                      {ann.title}
                    </div>

                    {/* Snippet */}
                    <div style={{
                      color: 'var(--text-muted)',
                      fontSize: 13,
                      marginBottom: 'var(--space-sm)',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      lineHeight: 1.55
                    }}>
                      {ann.content}
                    </div>

                    {/* Meta row */}
                    <div style={{
                      fontSize: 12,
                      color: 'var(--text-muted)',
                      display: 'flex',
                      gap: 'var(--space-md)',
                      alignItems: 'center',
                      flexWrap: 'wrap'
                    }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                        <div style={{ width: 20, height: 20, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: 9, fontWeight: 'bold' }}>
                          {ann.author_first_name[0]}{ann.author_last_name[0]}
                        </div>
                        <span>{ann.author_first_name} {ann.author_last_name}</span>
                      </span>
                      <span>Created: {formatDate(ann.created_at)}</span>
                      {ann.effective_date && (
                        <span>Effective: {formatDate(ann.effective_date)}</span>
                      )}
                      
                      {hrUser && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)', marginLeft: 'auto' }}>
                          <span style={{ fontWeight: 500 }}>{ann.read_count} read</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                            <div style={{ width: 60, height: 5, background: 'var(--border)', borderRadius: 3, overflow: 'hidden' }}>
                              <div style={{ width: `${Math.min(reachPercent, 100)}%`, height: '100%', background: '#D9B12E', borderRadius: 3 }} />
                            </div>
                            <span style={{ fontSize: 11, color: '#D9B12E', fontWeight: 600 }}>{Math.min(reachPercent, 100)}%</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* HR actions */}
                  {hrUser && (
                    <div style={{ display: 'flex', gap: 'var(--space-xs)', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => { setEditing(ann); setShowForm(true) }}
                        title="Edit"
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleView(ann)}
                        title="View"
                      >
                        View
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete(ann)}
                        title="Delete"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        
        {/* Pagination */}
        <Pagination
          currentPage={currentPage}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
        />
      </div>
      )}

      {/* Detail Modal */}
      {selected && (
        <DetailModal
          ann={selected}
          hrUser={hrUser}
          onClose={() => setSelected(null)}
          onRefresh={loadAnnouncements}
        />
      )}

      {/* Create / Edit Modal */}
      {showForm && (
        <FormModal
          editing={editing}
          departments={departments}
          onClose={() => { setShowForm(false); setEditing(null) }}
          onSuccess={() => { setShowForm(false); setEditing(null); loadAnnouncements() }}
        />
      )}
    </>
  )
}

// ── Detail Modal ──────────────────────────────────────────────────────────────

function DetailModal({ ann, hrUser, onClose, onRefresh }) {
  const { modal, showError, showConfirm } = useModal()
  const [uploading, setUploading] = useState(false)

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)

      // Use the shared api() helper — it handles auth token + FormData automatically
      await api(`/announcements/${ann.id}/upload`, {
        method: 'POST',
        body: formData,
      })

      onRefresh()
    } catch (err) {
      showError(err.message || 'Failed to upload file')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleDeleteAttachment = (idx) => {
    showConfirm({
      title: 'Delete Attachment',
      message: 'Are you sure you want to delete this attachment?',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`/announcements/${ann.id}/attachment/${idx}`)
          onRefresh()
        } catch (err) {
          showError(err.message)
        }
      }
    })
  }

  const handleDownload = (idx) => {
    apiBlob(`/announcements/${ann.id}/download/${idx}`)
      .then(blob => {
        const att = ann.attachments[idx]
        saveBlob(blob, att.originalName)
      })
      .catch(() => showError('Failed to download file'))
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div
        className="modal"
        style={{ maxWidth: 800 }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header with badges and close button */}
        <div style={{ 
          padding: 'var(--space-lg) var(--space-xl)', 
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start'
        }}>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', gap: 'var(--space-xs)', marginBottom: 'var(--space-sm)', alignItems: 'center' }}>
              <span className="badge badge-info" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                  <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                </svg>
                {ann.announcement_type.toUpperCase()}
              </span>
              {ann.priority !== 'Normal' && (
                <span className={ann.priority === 'Urgent' ? 'badge badge-danger' : 'badge badge-warning'} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                    <line x1="12" y1="9" x2="12" y2="13"/>
                    <line x1="12" y1="17" x2="12.01" y2="17"/>
                  </svg>
                  {ann.priority.toUpperCase()}
                </span>
              )}
            </div>
            <h2 style={{ margin: 0, fontSize: 24, fontWeight: 600, lineHeight: 1.25, letterSpacing: '-0.01em' }}>
              {ann.title}
            </h2>
          </div>
          <button className="close-btn" onClick={onClose} style={{ fontSize: 24 }}>×</button>
        </div>
        
        <div className="modal-body">
          {/* Info Cards Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-md)', marginBottom: 'var(--space-xl)' }}>
            <div style={{ background: 'var(--surface2)', borderRadius: 'var(--radius)', padding: 'var(--space-md)', display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
              <div style={{ 
                width: 40, 
                height: 40, 
                borderRadius: 'var(--radius)', 
                background: 'var(--primary)', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                  <circle cx="12" cy="7" r="4"/>
                </svg>
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2, fontWeight: 600 }}>AUTHOR</div>
                <div style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: 1.4 }}>
                  {ann.author_first_name} {ann.author_last_name}
                </div>
              </div>
            </div>
            
            <div style={{ background: 'var(--surface2)', borderRadius: 'var(--radius)', padding: 'var(--space-md)', display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
              <div style={{ 
                width: 40, 
                height: 40, 
                borderRadius: 'var(--radius)', 
                background: 'var(--info)', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                  <line x1="16" y1="2" x2="16" y2="6"/>
                  <line x1="8" y1="2" x2="8" y2="6"/>
                  <line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2, fontWeight: 600 }}>DATE POSTED</div>
                <div style={{ fontSize: 14, fontWeight: 500, lineHeight: 1.4 }}>{formatDate(ann.created_at)}</div>
              </div>
            </div>
            
            {ann.effective_date && (
              <div style={{ background: 'var(--surface2)', borderRadius: 'var(--radius)', padding: 'var(--space-md)', display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
                <div style={{ 
                  width: 40, 
                  height: 40, 
                  borderRadius: 'var(--radius)', 
                  background: '#D9B12E', 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'center',
                  flexShrink: 0
                }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
                  </svg>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2, fontWeight: 600 }}>EFFECTIVE DATE</div>
                  <div style={{ fontSize: 14, fontWeight: 500, lineHeight: 1.4 }}>{formatDate(ann.effective_date)}</div>
                </div>
              </div>
            )}
          </div>

          {/* Content */}
          <div style={{ 
            whiteSpace: 'pre-wrap', 
            lineHeight: 1.7, 
            fontSize: 15, 
            marginBottom: 'var(--space-xxl)',
            color: 'var(--text)'
          }}>
            {ann.content}
          </div>

          {/* Attachments Section */}
          {(ann.attachments && ann.attachments.length > 0) || hrUser ? (
            <div>
              <div style={{ 
                display: 'flex', 
                justifyContent: 'space-between', 
                alignItems: 'center', 
                marginBottom: 'var(--space-md)' 
              }}>
                <div style={{ 
                  fontSize: 12, 
                  color: 'var(--text-muted)', 
                  fontWeight: 600, 
                  letterSpacing: 0.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-xs)'
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
                  </svg>
                  ATTACHMENTS ({ann.attachments?.length || 0})
                </div>
                {hrUser && (
                  <label className="btn btn-sm btn-secondary" style={{ cursor: uploading ? 'not-allowed' : 'pointer', opacity: uploading ? 0.6 : 1 }}>
                    {uploading ? 'Uploading...' : '+ Add File'}
                    <input
                      type="file"
                      style={{ display: 'none' }}
                      onChange={handleFileUpload}
                      disabled={uploading}
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                    />
                  </label>
                )}
              </div>

              {ann.attachments && ann.attachments.length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: 'var(--space-sm)' }}>
                  {ann.attachments.map((att, idx) => {
                    const isPDF = att.originalName.toLowerCase().endsWith('.pdf')
                    const isExcel = att.originalName.toLowerCase().match(/\.(xlsx?|csv)$/)
                    const isWord = att.originalName.toLowerCase().match(/\.(docx?|txt)$/)
                    
                    return (
                      <div
                        key={idx}
                        style={{
                          background: 'var(--surface2)',
                          borderRadius: 'var(--radius)',
                          padding: 'var(--space-sm)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 'var(--space-sm)'
                        }}
                      >
                        <div style={{
                          width: 40,
                          height: 40,
                          borderRadius: 'var(--radius-sm)',
                          background: isPDF ? '#dc2626' : isExcel ? '#16a34a' : isWord ? '#2563eb' : 'var(--primary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}>
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                            <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
                            <polyline points="13 2 13 9 20 9"/>
                          </svg>
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ 
                            fontWeight: 500, 
                            fontSize: 13, 
                            marginBottom: 2,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            lineHeight: 1.4
                          }}>
                            {att.originalName}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                            {formatFileSize(att.size)}
                          </div>
                        </div>
                        <button
                          className="btn btn-sm btn-secondary"
                          onClick={() => handleDownload(idx)}
                          style={{ flexShrink: 0, padding: '4px 8px' }}
                          title="Download"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="7 10 12 15 17 10"/>
                            <line x1="12" y1="15" x2="12" y2="3"/>
                          </svg>
                        </button>
                        {hrUser && (
                          <button
                            className="btn btn-sm btn-danger"
                            onClick={() => handleDeleteAttachment(idx)}
                            style={{ flexShrink: 0, padding: '4px 8px' }}
                            title="Delete"
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <polyline points="3 6 5 6 21 6"/>
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                            </svg>
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, margin: 'var(--space-lg) 0', fontStyle: 'italic' }}>
                  No attachments available.
                </p>
              )}
              {ann.attachments?.map((att, idx) => (
                ['.jpg', '.jpeg', '.png'].includes(fileExtension(att.originalName)) &&
                <AttachmentImage key={`${att.filename}-${idx}`} annId={ann.id} index={idx} attachment={att} />
              ))}
            </div>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

function AttachmentImage({ annId, index, attachment }) {
  const [image, setImage] = useState('')
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    let url
    setImage('')
    setError(false)
    apiBlob(`/announcements/${annId}/download/${index}`).then(blob => {
      if (cancelled) return
      url = URL.createObjectURL(blob)
      setImage(url)
    }).catch(err => {
      console.error('Announcement image failed to load:', err)
      if (!cancelled) setError(true)
    })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [annId, index, attachment.filename])

  if (error) return <p role="alert">Could not load {attachment.originalName}.</p>
  if (!image) return <p role="status">Loading {attachment.originalName}...</p>
  return <img src={image} alt={attachment.originalName} style={{ display: 'block', maxWidth: '100%', maxHeight: 600, objectFit: 'contain', marginTop: 16 }} />
}

// ── Create / Edit Form Modal ──────────────────────────────────────────────────

const ANNOUNCEMENT_TYPES = ['Announcement', 'Memorandum', 'Circular', 'Order']
const ANNOUNCEMENT_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent']
const TARGET_AUDIENCES = [
  { value: 'All Employees', label: 'All Employees' },
  { value: 'Department', label: 'Specific Department' },
]

function FormModal({ editing, departments, onClose, onSuccess }) {
  const [form, setForm] = useState({
    title:             editing?.title             || '',
    content:           editing?.content           || '',
    announcement_type: editing?.announcement_type || '',
    priority:          editing?.priority          || '',
    effective_date:    editing?.effective_date    ? editing.effective_date.split('T')[0] : '',
    expiry_date:       editing?.expiry_date       ? editing.expiry_date.split('T')[0]   : '',
    target_audience:   editing?.target_audience   || '',
    department:        editing?.department        || '',
    is_published:      editing != null ? editing.is_published : true,
  })
  const [loading, setLoading] = useState(false)
  const [attachedFiles, setAttachedFiles] = useState([])
  const [uploading, setUploading] = useState(false)
  const { modal, showError, showAlert } = useModal()

  // An untouched stored date stays valid when editing; any changed date must be today or later.
  const today = todayISO()
  const originalEffective = editing?.effective_date ? editing.effective_date.split('T')[0] : ''
  const originalExpiry = editing?.expiry_date ? editing.expiry_date.split('T')[0] : ''
  const effectiveMin = originalEffective && originalEffective < today ? originalEffective : today
  const expiryFloor = form.effective_date && form.effective_date > today ? form.effective_date : today
  const expiryMin = originalExpiry && originalExpiry < expiryFloor ? originalExpiry : expiryFloor

  const validateForm = () => {
    if (!ANNOUNCEMENT_TYPES.includes(form.announcement_type)) return 'Please select a type from the list.'
    if (!ANNOUNCEMENT_PRIORITIES.includes(form.priority)) return 'Please select a priority from the list.'
    if (!TARGET_AUDIENCES.some(a => a.value === form.target_audience)) return 'Please select a target audience from the list.'
    if (form.target_audience === 'Department' && !form.department) return 'Please select a department.'
    if (form.effective_date && form.effective_date < today && form.effective_date !== originalEffective) {
      return 'Effective date cannot be in the past.'
    }
    if (form.expiry_date && form.expiry_date < today && form.expiry_date !== originalExpiry) {
      return 'Expiry date cannot be in the past.'
    }
    if (form.effective_date && form.expiry_date && form.expiry_date < form.effective_date) {
      return 'Expiry date cannot be earlier than the effective date.'
    }
    return null
  }

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return

    // Validate file types and sizes
    const allowedExtensions = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.jpg', '.jpeg', '.png']
    const maxSize = 10 * 1024 * 1024 // 10MB

    for (const file of files) {
      if (!allowedExtensions.includes(fileExtension(file.name))) {
        showError(`Invalid file type: ${file.name}. Only PDF, Word, Excel, and images are allowed.`)
        e.target.value = ''
        return
      }
      if (file.size === 0) {
        showError(`File is empty: ${file.name}. Choose a file with content.`)
        e.target.value = ''
        return
      }
      if (file.size > maxSize) {
        showError(`File too large: ${file.name}. Maximum size is 10MB.`)
        e.target.value = ''
        return
      }
    }

    setAttachedFiles(prev => [...prev, ...files])
    e.target.value = ''
  }

  const handleRemoveFile = (index) => {
    setAttachedFiles(prev => prev.filter((_, i) => i !== index))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const validationError = validateForm()
    if (validationError) {
      showError(validationError)
      return
    }
    setLoading(true)
    try {
      let announcementId
      
      if (editing) {
        await apiPut(`/announcements/${editing.id}`, form)
        announcementId = editing.id
      } else {
        const result = await apiPost('/announcements', form)
        announcementId = result.id
      }

      // Upload attached files if any
      if (attachedFiles.length > 0 && announcementId) {
        setUploading(true)
        for (const file of attachedFiles) {
          const formData = new FormData()
          formData.append('file', file)
          try {
            await api(`/announcements/${announcementId}/upload`, {
              method: 'POST',
              body: formData,
            })
          } catch (uploadErr) {
            console.error('File upload error:', uploadErr)
            showAlert(`Failed to upload ${file.name}: ${uploadErr.message}`, 'Upload Error')
          }
        }
        setUploading(false)
      }

      onSuccess()
    } catch (err) {
      showError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{ maxWidth: 720 }} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{editing ? 'Edit' : 'New'} Communication</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ padding: 'var(--space-xl)' }}>

            <div className="form-group">
              <label>Title *</label>
              <input
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                placeholder="Enter title..."
                required
              />
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>Type *</label>
                <select
                  value={form.announcement_type}
                  onChange={e => setForm({ ...form, announcement_type: e.target.value })}
                  required
                >
                  <option value="" disabled>Select type...</option>
                  {ANNOUNCEMENT_TYPES.map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Priority *</label>
                <select
                  value={form.priority}
                  onChange={e => setForm({ ...form, priority: e.target.value })}
                  required
                >
                  <option value="" disabled>Select priority...</option>
                  {ANNOUNCEMENT_PRIORITIES.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-grid">
              <div className="form-group">
                <label>Effective Date</label>
                <input
                  type="date"
                  value={form.effective_date}
                  min={effectiveMin}
                  onChange={e => setForm({ ...form, effective_date: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label>Expiry Date</label>
                <input
                  type="date"
                  value={form.expiry_date}
                  min={expiryMin}
                  onChange={e => setForm({ ...form, expiry_date: e.target.value })}
                />
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Cannot be before the effective date or in the past.
                </small>
              </div>
            </div>

            <div className="form-grid" style={{ gridTemplateColumns: form.target_audience === 'Department' ? '1fr 1fr' : '1fr' }}>
              <div className="form-group">
                <label>Target Audience *</label>
                <select
                  value={form.target_audience}
                  onChange={e => setForm({ ...form, target_audience: e.target.value, department: '' })}
                  required
                >
                  <option value="" disabled>Select target audience...</option>
                  {TARGET_AUDIENCES.map(a => (
                    <option key={a.value} value={a.value}>{a.label}</option>
                  ))}
                </select>
              </div>
              {form.target_audience === 'Department' && (
                <div className="form-group">
                  <label>Department *</label>
                  <select
                    value={form.department}
                    onChange={e => setForm({ ...form, department: e.target.value })}
                    required
                  >
                    <option value="">Select Department...</option>
                    {departments.filter(d => d.is_active).map(dept => (
                      <option key={dept.id} value={dept.name}>{dept.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="form-group">
              <label>Content *</label>
              <textarea
                value={form.content}
                onChange={e => setForm({ ...form, content: e.target.value })}
                rows={8}
                placeholder="Write the full content here..."
                required
                style={{ lineHeight: 1, resize: 'vertical' }}
              />
            </div>

            {/* File Attachments */}
            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
                </svg>
                Attach Files
              </label>
              
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', width: 'fit-content', marginTop: 'var(--space-xs)' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginRight: 'var(--space-xs)' }}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/>
                  <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                Choose Files
                <input
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleFileSelect}
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                />
              </label>
              
              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 'var(--space-xs) 0 0 0' }}>
                PDF, Word, Excel, or images (max 10MB each)
              </p>
              
              {/* Attached files list */}
              {attachedFiles.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xs)', marginTop: 'var(--space-sm)' }}>
                  {attachedFiles.map((file, idx) => {
                    const isPDF = file.name.toLowerCase().endsWith('.pdf')
                    const isExcel = file.name.toLowerCase().match(/\.(xlsx?|csv)$/)
                    const isWord = file.name.toLowerCase().match(/\.(docx?|txt)$/)
                    const isImage = file.type.startsWith('image/')
                    
                    return (
                      <div
                        key={idx}
                        style={{
                          background: 'var(--surface2)',
                          borderRadius: 'var(--radius)',
                          padding: 'var(--space-sm)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 'var(--space-sm)',
                          border: '1px solid var(--border)'
                        }}
                      >
                        <div style={{
                          width: 36,
                          height: 36,
                          borderRadius: 'var(--radius-sm)',
                          background: isPDF ? '#dc2626' : isExcel ? '#16a34a' : isWord ? '#2563eb' : isImage ? '#d97706' : 'var(--primary)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                            <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
                            <polyline points="13 2 13 9 20 9"/>
                          </svg>
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ 
                            fontSize: 13, 
                            fontWeight: 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            marginBottom: 2,
                            lineHeight: 1.4
                          }}>
                            {file.name}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                            {(file.size / 1024).toFixed(1)} KB
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ 
                            padding: '6px',
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-muted)',
                            cursor: 'pointer'
                          }}
                          onClick={() => handleRemoveFile(idx)}
                          title="Remove file"
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="18" y1="6" x2="6" y2="18"/>
                            <line x1="6" y1="6" x2="18" y2="18"/>
                          </svg>
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Publish toggle */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-sm)',
              padding: 'var(--space-md)',
              background: form.is_published ? 'var(--success-bg)' : 'var(--surface2)',
              borderRadius: 'var(--radius)',
              border: `1px solid ${form.is_published ? 'var(--success)' : 'var(--border)'}`,
              marginTop: 'var(--space-xs)'
            }}>
              <input
                type="checkbox"
                id="publish-toggle"
                checked={form.is_published}
                onChange={e => setForm({ ...form, is_published: e.target.checked })}
                style={{ width: 18, height: 18, cursor: 'pointer', flexShrink: 0 }}
              />
              <label htmlFor="publish-toggle" style={{ cursor: 'pointer', fontWeight: 500, margin: 0, fontSize: 14, flex: 1, lineHeight: 1.4 }}>
                {form.is_published
                  ? 'Published — visible to employees'
                  : 'Draft — not visible to employees yet'}
              </label>
            </div>

          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading || uploading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading || uploading}>
              {uploading ? 'Uploading files...' : loading ? 'Saving...' : form.is_published ? 'Publish' : 'Save Draft'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
