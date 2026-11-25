import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import './PageGuide.css';

/**
 * PageGuide Component
 * 
 * Displays contextual help and guidance for application pages as a floating button with modal.
 * Supports role-based content filtering.
 * 
 * @param {Object} props
 * @param {string} props.pageId - Unique identifier for the page (e.g., "employee-list")
 * @param {string} [props.className] - Optional additional CSS classes
 */
export default function PageGuide({ pageId, className = '' }) {
  const { user } = useAuth();
  
  // State management
  const [isOpen, setIsOpen] = useState(false);
  const [content, setContent] = useState(null);
  const [error, setError] = useState(null);

  // Load guide content on mount or when pageId/user role changes
  useEffect(() => {
    loadContent();
  }, [pageId, user?.role]);

  /**
   * Load guide content for the current page
   * Filters content based on user role
   */
  const loadContent = async () => {
    try {
      // Load content from guideContent.json
      const guideContentData = await import('../data/guideContent.json');
      const pageContent = guideContentData.default[pageId] || guideContentData[pageId];
      
      if (!pageContent) {
        // Fallback for missing content
        setContent({
          title: 'Page Guide',
          purpose: 'Guide content is being prepared for this page.',
          workflows: [],
          features: [],
          warnings: [],
          notes: []
        });
        setError(null);
        return;
      }
      
      // Filter content by user role
      const filtered = filterContentByRole(pageContent, user?.role);
      setContent(filtered);
      setError(null);
    } catch (err) {
      setError('Failed to load guide content');
      console.error('PageGuide error:', err);
    }
  };

  /**
   * Toggle modal open/close
   */
  const handleToggle = () => {
    setIsOpen(!isOpen);
  };

  /**
   * Close modal when clicking outside
   */
  const handleOverlayClick = (e) => {
    if (e.target === e.currentTarget) {
      setIsOpen(false);
    }
  };

  /**
   * Close modal on Escape key
   */
  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    
    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden'; // Prevent background scroll
    }
    
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  /**
   * Filter guide content based on user role
   * @param {Object} content - Guide content object
   * @param {string} userRole - Current user's role
   * @returns {Object} Filtered content
   */
  const filterContentByRole = (content, userRole) => {
    if (!userRole || !content) return content;

    const filtered = { ...content };

    // Filter workflows by required role
    if (filtered.workflows) {
      filtered.workflows = filtered.workflows.filter(
        w => !w.requiredRole || w.requiredRole === userRole || isHigherRole(userRole, w.requiredRole)
      );
    }

    // Filter features by required role
    if (filtered.features) {
      filtered.features = filtered.features.filter(
        f => !f.requiredRole || f.requiredRole === userRole || isHigherRole(userRole, f.requiredRole)
      );
    }

    // Add role-specific content if available
    if (filtered.roleSpecific && filtered.roleSpecific[userRole]) {
      const roleContent = filtered.roleSpecific[userRole];
      if (roleContent.workflows) {
        filtered.workflows = [...(filtered.workflows || []), ...roleContent.workflows];
      }
      if (roleContent.features) {
        filtered.features = [...(filtered.features || []), ...roleContent.features];
      }
      if (roleContent.notes) {
        filtered.notes = [...(filtered.notes || []), ...roleContent.notes];
      }
    }

    return filtered;
  };

  /**
   * Check if user role has higher privileges than required role
   * @param {string} userRole - Current user's role
   * @param {string} requiredRole - Required role for content
   * @returns {boolean} True if user has sufficient privileges
   */
  const isHigherRole = (userRole, requiredRole) => {
    const hierarchy = [
      'Super Administrator',
      'HR Administrator',
      'Payroll Officer',
      'Finance / Auditor',
      'Department Supervisor',
      'Regular Employee'
    ];
    
    const userIndex = hierarchy.indexOf(userRole);
    const requiredIndex = hierarchy.indexOf(requiredRole);
    
    return userIndex !== -1 && requiredIndex !== -1 && userIndex <= requiredIndex;
  };

  // Don't render if no content
  if (!content) return null;

  return (
    <>
      {/* Floating Help Button */}
      <button
        className={`page-guide-fab ${className}`}
        onClick={handleToggle}
        aria-label="Open page guide"
        title="Help"
        type="button"
      >
        <QuestionIcon />
      </button>

      {/* Modal Overlay */}
      {isOpen && (
        <div 
          className="page-guide-modal-overlay"
          onClick={handleOverlayClick}
          role="dialog"
          aria-modal="true"
          aria-labelledby="guide-modal-title"
        >
          <div className="page-guide-modal">
            {/* Modal Header */}
            <div className="page-guide-modal-header">
              <div className="page-guide-modal-title-wrapper">
                <InfoIcon />
                <h2 id="guide-modal-title">{content.title}</h2>
              </div>
              <button
                className="page-guide-modal-close"
                onClick={() => setIsOpen(false)}
                aria-label="Close guide"
                type="button"
              >
                <CloseIcon />
              </button>
            </div>

            {/* Modal Content */}
            <div className="page-guide-modal-content">
              {error ? (
                <div className="guide-error">
                  <p>{error}</p>
                </div>
              ) : (
                <>
                  <div className="guide-section guide-purpose">
                    <p>{content.purpose}</p>
                  </div>

                  {content.warnings && content.warnings.length > 0 && (
                    <div className="guide-section guide-warnings">
                      <h3>Important Warnings</h3>
                      {content.warnings.map((warning, idx) => (
                        <div key={idx} className={`guide-warning warning-${warning.type}`}>
                          <WarningIcon type={warning.type} />
                          <p>{warning.message}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {content.workflows && content.workflows.length > 0 && (
                    <div className="guide-section guide-workflows">
                      <h3>How to Use</h3>
                      {content.workflows.map((workflow, idx) => (
                        <div key={idx} className="guide-workflow">
                          <h4>
                            {workflow.name}
                            {workflow.optional && <span className="optional-badge">Optional</span>}
                          </h4>
                          <ol>
                            {workflow.steps.map((step, stepIdx) => (
                              <li key={stepIdx}>{step}</li>
                            ))}
                          </ol>
                        </div>
                      ))}
                    </div>
                  )}

                  {content.features && content.features.length > 0 && (
                    <div className="guide-section guide-features">
                      <h3>Available Features</h3>
                      <ul>
                        {content.features.map((feature, idx) => (
                          <li key={idx}>
                            <strong>{feature.name}:</strong> {feature.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {content.notes && content.notes.length > 0 && (
                    <div className="guide-section guide-notes">
                      <h3>Notes</h3>
                      <ul>
                        {content.notes.map((note, idx) => (
                          <li key={idx}>{note.message}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// Icon Components
function QuestionIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
      <line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="16" x2="12" y2="12"/>
      <line x1="12" y1="8" x2="12.01" y2="8"/>
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="18" y1="6" x2="6" y2="18"/>
      <line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  );
}

function WarningIcon({ type }) {
  if (type === 'critical') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/>
        <line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
      <line x1="12" y1="9" x2="12" y2="13"/>
      <line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  );
}
