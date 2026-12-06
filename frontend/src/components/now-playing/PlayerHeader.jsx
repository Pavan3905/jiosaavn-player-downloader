import React from 'react'
import { ChevronDown, MoreHorizontal } from 'lucide-react'

export function PlayerHeader({
  playingFrom = '',
  onMinimize,
  onOpenOverflow,
  overflowOpen = false,
  overflowButtonRef
}) {
  return (
    <header className="np-header">
      <div className="np-header-side">
        <button
          type="button"
          className="np-icon-btn np-minimize-btn"
          onClick={onMinimize}
          aria-label="Minimize Now Playing"
          title="Minimize (Esc)"
        >
          <ChevronDown size={22} />
        </button>
      </div>

      <div className="np-header-context">
        <span className="np-header-kicker">Now Playing</span>
        {playingFrom ? (
          <span className="np-header-source" title={`Playing from ${playingFrom}`}>
            Playing from {playingFrom}
          </span>
        ) : null}
      </div>

      <div className="np-header-side np-header-side-right">
        <button
          ref={overflowButtonRef}
          type="button"
          className={`np-icon-btn ${overflowOpen ? 'is-active' : ''}`}
          onClick={onOpenOverflow}
          aria-label="More track options"
          aria-haspopup="menu"
          aria-expanded={overflowOpen}
          title="More options"
        >
          <MoreHorizontal size={20} />
        </button>
      </div>
    </header>
  )
}
