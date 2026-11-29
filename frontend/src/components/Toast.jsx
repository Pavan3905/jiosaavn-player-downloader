import React from 'react'

export function Toast({ message, isError, isVisible }) {
  return (
    <div
      className={`toast-msg ${isVisible ? 'show' : ''} ${isError ? 'error' : ''}`}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      {message}
    </div>
  )
}
