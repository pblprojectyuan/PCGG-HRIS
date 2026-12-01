import { useState, useEffect } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import BackButton from '../../components/BackButton'
import { useModal } from '../../components/AppModals'

const TABS = [
  {
    id: 'types',
    label: 'License Types',
    singular: 'License Type',
    endpoint: '/license-types',
    hasAbbreviation: false,
    placeholder: 'e.g., Certified Public Accountant'
  },
  {
    id: 'authorities',
    label: 'Issuing Authorities',
    singular: 'Issuing Authority',
    endpoint: '/issuing-authorities',
    hasAbbreviation: true,
    placeholder: 'e.g., Professional Regulation Commission'
  }
]

export default function LicenseLookupManager() {
  const [activeTab, setActiveTab] = useState('types')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingItem, setEditingItem] = useState(null)
  const { modal, showError, showConfirm } = useModal()

  const tab = TABS.find(t => t.id === activeTab)

  useEffect(() => {
    loadItems()
  }, [activeTab])

  const loadItems = async () => {
    setLoading(true)
    try {
      const data = await apiGet(tab.endpoint)
      setItems(data)
    } catch (err) {
      showError(err.message, `Error Loading ${tab.label}`)
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = (item) => {
    showConfirm({
      title: `Delete ${tab.singular}`,
      message: `Are you sure you want to delete "${item.name}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiDelete(`${tab.endpoint}/${item.id}`)
          loadItems()
        } catch (err) {
          showError(err.message, `Error Deleting ${tab.singular}`)
        }
      }
    })
  }

  return (
    <>
      {modal}
      <PageGuide pageId="license-lookup-manager" />
      <BackButton fallback="/licenses" />

      <div className="page-header">
        <div className="page-header-left">
          <h2>License Reference Data</h2>
          <p>Manage the options available in the License Renewals dropdowns</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditingItem(null); setShowModal(true) }}>
          + Add {tab.singular}
        </button>
      </div>

      {/* Tab nav */}
      <div style={{ display: 'flex', gap: 2, marginBottom: 16, borderBottom: '2px solid var(--border)' }}>
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            style={{
              padding: '10px 18px', border: 'none', cursor: 'pointer',
              background: activeTab === t.id ? 'var(--primary)' : 'transparent',
              color: activeTab === t.id ? '#fff' : 'var(--text)',
              borderRadius: '6px 6px 0 0', fontWeight: activeTab === t.id ? 600 : 400
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                {tab.hasAbbreviation && <th>Abbreviation</th>}
                <th>Description</th>
                <th style={{ textAlign: 'center' }}>In Use</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={tab.hasAbbreviation ? 6 : 5} style={{ textAlign: 'center', padding: 40 }}>
                    Loading...
                  </td>
                </tr>
              ) : (
                <>
                  {items.map(item => (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 500 }}>{item.name}</td>
                      {tab.hasAbbreviation && (
                        <td><code style={{ fontSize: 11 }}>{item.abbreviation || '—'}</code></td>
                      )}
                      <td style={{ color: 'var(--text-muted)', fontSize: 13, maxWidth: 340 }}>
                        {item.description || '—'}
                      </td>
                      <td style={{ textAlign: 'center' }}>{item.usage_count || 0}</td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={`badge badge-${item.is_active ? 'success' : 'default'}`}>
                          {item.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => { setEditingItem(item); setShowModal(true) }}
                          >
                            Edit
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDelete(item)}
                            disabled={Number(item.usage_count) > 0}
                            title={Number(item.usage_count) > 0
                              ? 'Used by one or more licence records — reassign them first'
                              : `Delete this ${tab.singular.toLowerCase()}`}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={tab.hasAbbreviation ? 6 : 5} style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                        No {tab.label.toLowerCase()} found. Add your first one to get started.
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <LookupModal
          tab={tab}
          item={editingItem}
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            loadItems()
            setShowModal(false)
          }}
        />
      )}
    </>
  )
}

function LookupModal({ tab, item, onClose, onSuccess }) {
  const [formData, setFormData] = useState({
    name: item?.name || '',
    abbreviation: item?.abbreviation || '',
    description: item?.description || '',
    sort_order: item?.sort_order ?? 0,
    is_active: item?.is_active ?? true
  })
  const [loading, setLoading] = useState(false)
  const { modal, showError } = useModal()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      const payload = {
        name: formData.name,
        description: formData.description,
        sort_order: Number(formData.sort_order) || 0,
        is_active: formData.is_active
      }
      if (tab.hasAbbreviation) payload.abbreviation = formData.abbreviation || null

      if (item) {
        await apiPut(`${tab.endpoint}/${item.id}`, payload)
      } else {
        await apiPost(tab.endpoint, payload)
      }
      onSuccess()
    } catch (err) {
      showError(err.message, `Error ${item ? 'Updating' : 'Creating'} ${tab.singular}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{item ? `Edit ${tab.singular}` : `Add New ${tab.singular}`}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Name *</label>
              <input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder={tab.placeholder}
                required
              />
              {item && Number(item.usage_count) > 0 && (
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Renaming will update the {item.usage_count} licence record(s) using this value
                </small>
              )}
            </div>

            {tab.hasAbbreviation && (
              <div className="form-group">
                <label>Abbreviation</label>
                <input
                  value={formData.abbreviation}
                  onChange={(e) => setFormData({ ...formData, abbreviation: e.target.value })}
                  placeholder="e.g., PRC"
                  maxLength={40}
                />
              </div>
            )}

            <div className="form-group">
              <label>Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows="3"
                placeholder="Optional description"
              />
            </div>

            <div className="form-group">
              <label>Sort Order</label>
              <input
                type="number"
                value={formData.sort_order}
                onChange={(e) => setFormData({ ...formData, sort_order: e.target.value })}
              />
              <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Controls the order options appear in dropdowns (lowest first)
              </small>
            </div>

            <div className="form-group">
              <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  style={{ marginRight: 8 }}
                />
                <span>Active</span>
              </label>
              <small style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 24 }}>
                Inactive entries won't appear in the License Renewals dropdowns
              </small>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Saving...' : item ? `Update ${tab.singular}` : `Create ${tab.singular}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
