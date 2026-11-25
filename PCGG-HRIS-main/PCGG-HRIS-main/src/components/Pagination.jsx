import { useMemo } from 'react'

/**
 * Reusable Pagination Component
 * 
 * @param {number} currentPage - Current active page (1-indexed)
 * @param {number} totalItems - Total number of items
 * @param {number} itemsPerPage - Number of items per page
 * @param {function} onPageChange - Callback when page changes
 * @param {number} maxVisiblePages - Maximum number of page buttons to show (default: 5)
 */
export default function Pagination({ 
  currentPage, 
  totalItems, 
  itemsPerPage, 
  onPageChange,
  maxVisiblePages = 5 
}) {
  const totalPages = Math.ceil(totalItems / itemsPerPage)

  // Calculate which page numbers to show
  const pageNumbers = useMemo(() => {
    if (totalPages <= maxVisiblePages) {
      // Show all pages if total is less than max
      return Array.from({ length: totalPages }, (_, i) => i + 1)
    }

    const halfVisible = Math.floor(maxVisiblePages / 2)
    let startPage = Math.max(1, currentPage - halfVisible)
    let endPage = Math.min(totalPages, startPage + maxVisiblePages - 1)

    // Adjust start if we're near the end
    if (endPage - startPage < maxVisiblePages - 1) {
      startPage = Math.max(1, endPage - maxVisiblePages + 1)
    }

    return Array.from({ length: endPage - startPage + 1 }, (_, i) => startPage + i)
  }, [currentPage, totalPages, maxVisiblePages])

  if (totalPages <= 1) return null

  const startItem = (currentPage - 1) * itemsPerPage + 1
  const endItem = Math.min(currentPage * itemsPerPage, totalItems)

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: 'var(--space-md) var(--space-lg)',
      borderTop: '1px solid var(--border)',
      background: 'var(--surface)',
      gap: 'var(--space-md)',
      flexWrap: 'wrap'
    }}>
      {/* Items count */}
      <div style={{
        fontSize: 13,
        color: 'var(--text-muted)',
        fontWeight: 500
      }}>
        Showing <strong style={{ color: 'var(--text)' }}>{startItem}-{endItem}</strong> of <strong style={{ color: 'var(--text)' }}>{totalItems}</strong>
      </div>

      {/* Page buttons */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-xs)',
        flexWrap: 'wrap'
      }}>
        {/* Previous button */}
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
          style={{
            opacity: currentPage === 1 ? 0.5 : 1,
            cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
            padding: '6px 10px'
          }}
          title="Previous page"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6"/>
          </svg>
        </button>

        {/* First page + ellipsis */}
        {pageNumbers[0] > 1 && (
          <>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onPageChange(1)}
              style={{
                minWidth: 36,
                padding: '6px 10px',
                fontWeight: 500
              }}
            >
              1
            </button>
            {pageNumbers[0] > 2 && (
              <span style={{ color: 'var(--text-muted)', padding: '0 4px' }}>...</span>
            )}
          </>
        )}

        {/* Page numbers */}
        {pageNumbers.map(pageNum => (
          <button
            key={pageNum}
            className="btn btn-sm"
            onClick={() => onPageChange(pageNum)}
            style={{
              minWidth: 36,
              padding: '6px 10px',
              fontWeight: 500,
              background: pageNum === currentPage ? '#D9B12E' : 'var(--surface)',
              color: pageNum === currentPage ? '#0F2F4F' : 'var(--text)',
              border: pageNum === currentPage ? 'none' : '1px solid var(--border)',
              cursor: pageNum === currentPage ? 'default' : 'pointer'
            }}
          >
            {pageNum}
          </button>
        ))}

        {/* Last page + ellipsis */}
        {pageNumbers[pageNumbers.length - 1] < totalPages && (
          <>
            {pageNumbers[pageNumbers.length - 1] < totalPages - 1 && (
              <span style={{ color: 'var(--text-muted)', padding: '0 4px' }}>...</span>
            )}
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => onPageChange(totalPages)}
              style={{
                minWidth: 36,
                padding: '6px 10px',
                fontWeight: 500
              }}
            >
              {totalPages}
            </button>
          </>
        )}

        {/* Next button */}
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages}
          style={{
            opacity: currentPage === totalPages ? 0.5 : 1,
            cursor: currentPage === totalPages ? 'not-allowed' : 'pointer',
            padding: '6px 10px'
          }}
          title="Next page"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="9 18 15 12 9 6"/>
          </svg>
        </button>
      </div>
    </div>
  )
}
