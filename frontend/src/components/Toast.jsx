import React from 'react'

export function Toast({ message, isError, isVisible, actionLabel = '', onAction }) {
  return (
    <div
      className={`toast-msg ${isVisible ? 'show' : ''} ${isError ? 'error' : ''} ${actionLabel ? 'has-action' : ''}`}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      <span className="toast-text">{message}</span>
      {actionLabel && onAction && (
        <button type="button" className="toast-action-btn" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}
