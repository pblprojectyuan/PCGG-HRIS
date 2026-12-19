/**
 * Submit / action button that morphs into a centred spinner while its request
 * runs (styles: "Submit morph" in index.css).
 *
 *   <SubmitButton loading={saving}>Save changes</SubmitButton>
 *   <SubmitButton loading={busy} success={saved} className="btn btn-secondary btn-sm" type="button" onClick={...}>
 *
 * - The label stays in the layout (only faded), so width and height never jump.
 * - While loading the button is disabled (no double submits) and aria-busy.
 * - `success` shows a brief tick in place of the label once the request is done.
 * - Screen readers hear `loadingLabel` while it runs.
 */
export default function SubmitButton({
  loading = false,
  success = false,
  disabled = false,
  type = 'submit',
  className = 'btn btn-primary',
  loadingLabel = 'Working, please wait',
  children,
  ...rest
}) {
  return (
    <button
      type={type}
      className={className}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-submitting={loading ? '' : undefined}
      data-submit-done={success && !loading ? '' : undefined}
      // The page-wide enhancer leaves this button alone: it manages itself.
      data-submit-morph="off"
      {...rest}
    >
      <span className="btn-label">{children}</span>
      {loading && <span className="doc-sr-only" role="status">{loadingLabel}</span>}
    </button>
  )
}
