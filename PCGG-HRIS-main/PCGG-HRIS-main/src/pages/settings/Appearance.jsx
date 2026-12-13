import { motion } from 'framer-motion'
import { THEMES, useTheme } from '../../context/ThemeContext'
import { DURATION, EASE_IN_OUT } from '../../motion/tokens'
import PageGuide from '../../components/PageGuide'
import './Appearance.css'

export default function Appearance() {
  const { theme, setTheme, error } = useTheme()
  return (
    <>
      <PageGuide pageId="appearance" />
      <div className="page-header">
        <div className="page-header-left">
          <div className="breadcrumb">Settings</div>
          <h2>Appearance</h2>
          <p>Make the workspace yours, while keeping PCGG's navy and gold identity.</p>
        </div>
      </div>
      <section className="card">
        <div className="card-header"><h3>Workspace theme</h3></div>
        <div className="card-body">
          <p className="text-muted">Choose a palette. Changes apply immediately and are saved only in this browser.</p>
          {error && <div className="alert alert-warning" role="alert">{error}</div>}
          <fieldset className="appearance-options">
            <legend className="doc-sr-only">Choose workspace theme</legend>
            {THEMES.map(option => (
              <label key={option.id} className={`appearance-option ${theme === option.id ? 'is-selected' : ''}`}>
                {theme === option.id && <motion.span layoutId="appearance-selection" className="appearance-selection-ring"
                  aria-hidden="true" transition={{ layout: { duration: DURATION.move, ease: EASE_IN_OUT } }} />}
                <span className={`appearance-preview appearance-preview--${option.id}`} aria-hidden="true">
                  <span className="appearance-preview-sidebar" />
                  <span className="appearance-preview-workspace">
                    <span className="appearance-preview-header" />
                    <span className="appearance-preview-card" />
                    <span className="appearance-preview-line" />
                  </span>
                </span>
                <span className="appearance-option-heading">
                  <input type="radio" name="workspace-theme" aria-label={option.name} value={option.id} checked={theme === option.id}
                    onChange={event => setTheme(option.id, event.currentTarget)} onClick={event => { if (theme === option.id && error) setTheme(option.id, event.currentTarget) }} />
                  <span>{option.name}</span>
                </span>
                <span className="appearance-option-description">{option.description}</span>
              </label>
            ))}
          </fieldset>
          <p role="status" aria-live="polite">
            {THEMES.find(option => option.id === theme).name} theme is active{error ? ' for this visit.' : '.'}
          </p>
        </div>
      </section>
      <div className="card appearance-notes">
        <div className="card-body">
          <h3>Same system, your preferred finish</h3>
          <p>Classic, Soft Navy, and Deep Navy use light reading areas; Dark uses a low-glare dark workspace. Dashboard chart colors, official forms, printouts and record data stay unchanged.</p>
          <p>Switching gently fades the new theme in from the option you select. If your device requests reduced motion, changes are instant.</p>
          <button type="button" className="btn btn-secondary" onClick={event => setTheme('classic', event.currentTarget)}>Restore Classic theme</button>
        </div>
      </div>
    </>
  )
}
