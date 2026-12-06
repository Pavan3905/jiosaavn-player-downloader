import React, { useRef } from 'react'

export function LanguageChips({
  languages = ['All', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Punjabi'],
  selected = 'All',
  onSelect
}) {
  const listRef = useRef(null)

  const handleKeyDown = (e, idx) => {
    const buttons = listRef.current ? [...listRef.current.querySelectorAll('[role="radio"]')] : []
    if (!buttons.length) return
    let nextIdx = -1
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % buttons.length
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + buttons.length) % buttons.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = buttons.length - 1
    if (nextIdx >= 0) {
      e.preventDefault()
      buttons[nextIdx]?.focus()
    }
  }

  return (
    <div className="lang-chips-wrap">
      <div
        ref={listRef}
        className="lang-chips-rail"
        role="radiogroup"
        aria-label="Filter discovery feed by language"
      >
        {languages.map((lang, idx) => {
          const isSelected = selected === lang
          return (
            <button
              key={lang}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`lang-chip ${isSelected ? 'is-selected' : ''}`}
              onClick={() => onSelect?.(lang)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
            >
              {lang}
            </button>
          )
        })}
      </div>
    </div>
  )
}
