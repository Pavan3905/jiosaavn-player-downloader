import React, { useEffect, useRef } from 'react'
import { AlertTriangle, X } from 'lucide-react'

export function ConfirmDialog({
  isOpen = false,
  title = 'Confirm action',
  description = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel
}) {
  const cancelBtnRef = useRef(null)

  useEffect(() => {
    if (!isOpen) return undefined
    requestAnimationFrame(() => cancelBtnRef.current?.focus())
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCancel?.()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [isOpen, onCancel])

  if (!isOpen) return null

  return (
    <div className="modal-overlay" onClick={onCancel} role="presentation">
      <div
        className="confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="confirm-head">
          <span className={`confirm-icon ${destructive ? 'is-danger' : ''}`} aria-hidden="true">
            <AlertTriangle size={18} />
          </span>
          <h2 id="confirm-dialog-title">{title}</h2>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onCancel}
            aria-label="Close dialog"
          >
            <X size={17} />
          </button>
        </div>

        {description && (
          <p id="confirm-dialog-desc" className="confirm-desc">
            {description}
          </p>
        )}

        <div className="confirm-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn-confirm-cancel"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn-confirm-submit ${destructive ? 'is-danger' : ''}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
