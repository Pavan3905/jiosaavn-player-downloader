import React from 'react'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' }
]

export function HistoryFilters({ activeFilter = 'all', onChange }) {
  return (
    <div className="history-filters" role="tablist" aria-label="Filter history by date">
      {FILTERS.map((f) => {
        const active = activeFilter === f.id
        return (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`history-filter-pill ${active ? 'is-active' : ''}`}
            onClick={() => onChange?.(f.id)}
          >
            {f.label}
          </button>
        )
      })}
    </div>
  )
}
