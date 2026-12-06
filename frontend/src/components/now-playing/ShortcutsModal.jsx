import React, { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

const SHORTCUTS = [
  ['/', 'Focus search'],
  ['Space', 'Play / Pause'],
  ['← / →', 'Seek back / ahead 5s'],
  ['Shift + ← / →', 'Previous / Next track'],
  ['↑ / ↓', 'Volume up / down'],
  ['M', 'Mute / Unmute'],
  ['L', 'Like / Unlike track'],
  ['S', 'Toggle shuffle'],
  ['R', 'Cycle repeat mode'],
  ['Y', 'Open Lyrics'],
  ['Q', 'Open Queue'],
  ['G then H', 'Go to Home'],
  ['G then Y', 'Go to History'],
  ['Esc', 'Close / Minimize']
]

export function ShortcutsModal({ isOpen = false, onClose }) {
  const closeBtnRef = useRef(null)

  useEffect(() => {
    if (!isOpen) return undefined
    requestAnimationFrame(() => closeBtnRef.current?.focus())
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div className="np-shortcuts-backdrop" onClick={onClose} role="presentation">
      <div
        className="np-shortcuts-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="np-shortcuts-head">
          <h3>Keyboard shortcuts</h3>
          <button
            ref={closeBtnRef}
            type="button"
            className="np-icon-btn"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
          >
            <X size={18} />
          </button>
        </div>

        <ul className="np-shortcuts-list">
          {SHORTCUTS.map(([keys, desc]) => (
            <li key={keys} className="np-shortcut-row">
              <span>{desc}</span>
              <kbd className="np-kbd">{keys}</kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
