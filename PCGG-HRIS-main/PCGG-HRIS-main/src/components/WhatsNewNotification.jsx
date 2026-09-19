import { useState, useEffect } from 'react'
import { XIcon } from './Icons'
import './WhatsNewNotification.css'

/**
 * WhatsNewNotification Component
 * 
 * Displays a "What's New" notification to inform users about the new salary grade system.
 * The notification appears on first login after migration and can be dismissed.
 * Dismissal state is stored in localStorage.
 */
export default function WhatsNewNotification() {
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    // Check if the notification has been dismissed
    const dismissed = localStorage.getItem('whatsNew_salaryGradeSystem_dismissed')
    
    if (!dismissed) {
      // Show notification after a short delay for better UX
      const timer = setTimeout(() => {
        setIsVisible(true)
      }, 500)
      
      return () => clearTimeout(timer)
    }
  }, [])

  const handleDismiss = () => {
    setIsVisible(false)
    // Store dismissal in localStorage
    localStorage.setItem('whatsNew_salaryGradeSystem_dismissed', 'true')
  }

  if (!isVisible) return null

  return (
    <div className="whats-new-overlay">
      <div className="whats-new-modal">
        <div className="whats-new-header">
          <div className="whats-new-badge">✨ What's New</div>
          <button className="whats-new-close" onClick={handleDismiss} aria-label="Close notification">
            <XIcon />
          </button>
        </div>
        
        <div className="whats-new-body">
          <h2>Welcome to the New Salary Grade System!</h2>
          <p className="whats-new-intro">
            We've upgraded the PCGG HRIS to use the official Philippine government salary grade structure. 
            This brings better standardization, clearer career progression, and automated salary calculations.
          </p>

          <div className="whats-new-section">
            <h3>🎯 Key Changes</h3>
            <ul>
              <li><strong>Salary Grades & Steps:</strong> Employees are now assigned to positions with salary grades (SG 1-33) and steps (1-8)</li>
              <li><strong>Position-Based System:</strong> Your salary is determined by your position's salary grade and your current step</li>
              <li><strong>Step Increments:</strong> Annual salary increases happen through step increments within your grade</li>
              <li><strong>Structured Promotions:</strong> Clear promotion paths with defined requirements and salary increases</li>
            </ul>
          </div>

          <div className="whats-new-section">
            <h3>📚 Learn More</h3>
            <div className="whats-new-links">
              <a href="/salary-grades" className="whats-new-link">
                <span className="link-icon">📊</span>
                <div>
                  <div className="link-title">Salary Grade Manager</div>
                  <div className="link-desc">View the complete salary schedule</div>
                </div>
              </a>
              <a href="/positions" className="whats-new-link">
                <span className="link-icon">💼</span>
                <div>
                  <div className="link-title">Positions Manager</div>
                  <div className="link-desc">Explore organizational positions</div>
                </div>
              </a>
              <a href="/docs/SALARY_GRADE_MIGRATION_FAQ.md" target="_blank" rel="noopener noreferrer" className="whats-new-link">
                <span className="link-icon">❓</span>
                <div>
                  <div className="link-title">Migration FAQ</div>
                  <div className="link-desc">Frequently asked questions and troubleshooting</div>
                </div>
              </a>
            </div>
          </div>

          <div className="whats-new-footer-note">
            <strong>Note:</strong> Your previous salary data has been preserved. All conversions are logged for audit purposes.
          </div>
        </div>

        <div className="whats-new-footer">
          <button className="btn btn-primary" onClick={handleDismiss}>
            Got it, thanks!
          </button>
        </div>
      </div>
    </div>
  )
}
