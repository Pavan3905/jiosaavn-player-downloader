import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Clock3, FolderPlus, ListMusic, Pause, Play, Search, Trash2, X } from 'lucide-react'
import { HistoryFilters } from './HistoryFilters.jsx'
import { HistoryRow } from './HistoryRow.jsx'
import { ConfirmDialog } from './ConfirmDialog.jsx'
import '../../styles/library-history.css'

const PAGE_CHUNK = 50
const VIRTUAL_THRESHOLD = 100
const ITEM_HEIGHT = 64

function getDateBucketLabel(isoString, now = new Date()) {
  const ts = Date.parse(isoString)
  if (!Number.isFinite(ts)) return 'Earlier'
  const d = new Date(ts)
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startYesterday = startToday - 86400000
  const startWeek = startToday - 6 * 86400000
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime()

  if (ts >= startToday) return 'Today'
  if (ts >= startYesterday) return 'Yesterday'
  if (ts >= startWeek) return 'This week'
  if (ts >= startMonth) return 'Earlier this month'
  return d.toLocaleDateString([], { month: 'long', year: 'numeric' })
}

function entryMatchesFilter(entry, filter, query, now) {
  const ts = Date.parse(entry.playedAt)
  if (!Number.isFinite(ts)) return false
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  if (filter === 'today' && ts < startToday) return false
  if (filter === 'week' && ts < startToday - 6 * 86400000) return false
  if (filter === 'month' && ts < new Date(now.getFullYear(), now.getMonth(), 1).getTime()) return false

  if (!query) return true
  const q = query.toLowerCase()
  return (
    entry.title.toLowerCase().includes(q) ||
    entry.artist.toLowerCase().includes(q) ||
    entry.album.toLowerCase().includes(q) ||
    entry.contextName.toLowerCase().includes(q)
  )
}

export function HistoryPage({
  entries = [],
  isPaused = false,
  currentTrackId = '',
  isPlaying = false,
  likedIds,
  mobileSearchOpen: controlledSearchOpen,
  onCloseMobileSearch,
  onTogglePaused,
  onClearAll,
  onRemoveEntry,
  onRemoveMany,
  onPlayEntry,
  onPlayNext,
  onAddToQueue,
  onAddToPlaylist,
  onToggleLike,
  onGoToArtist,
  onBrowseTrending
}) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [localSearchOpen, setLocalSearchOpen] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE_CHUNK)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [scrollState, setScrollState] = useState({ scrollTop: 0, height: 640 })
  const listWrapRef = useRef(null)
  const searchInputRef = useRef(null)
  const mobileSearchOpen = controlledSearchOpen ?? localSearchOpen

  useEffect(() => {
    if (mobileSearchOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus?.())
    }
  }, [mobileSearchOpen])

  const filteredEntries = useMemo(() => {
    const now = new Date()
    const trimmed = query.trim()
    return entries.filter((entry) => entryMatchesFilter(entry, filter, trimmed, now))
  }, [entries, filter, query])

  const loadedEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  )

  const hasMore = loadedEntries.length < filteredEntries.length

  const flatRows = useMemo(() => {
    const now = new Date()
    const rows = []
    let lastHeader = ''
    for (const entry of loadedEntries) {
      const label = getDateBucketLabel(entry.playedAt, now)
      if (label !== lastHeader) {
        lastHeader = label
        rows.push({ type: 'header', id: `hdr-${label}`, label })
      }
      rows.push({ type: 'entry', id: entry.id, entry })
    }
    return rows
  }, [loadedEntries])

  const shouldVirtualize = flatRows.length > VIRTUAL_THRESHOLD
  let renderRows = flatRows
  let topSpacer = 0
  let bottomSpacer = 0
  if (shouldVirtualize) {
    const startIdx = Math.max(0, Math.floor(scrollState.scrollTop / ITEM_HEIGHT) - 8)
    const count = Math.ceil(scrollState.height / ITEM_HEIGHT) + 16
    const endIdx = Math.min(flatRows.length, startIdx + count)
    renderRows = flatRows.slice(startIdx, endIdx)
    topSpacer = startIdx * ITEM_HEIGHT
    bottomSpacer = Math.max(0, (flatRows.length - endIdx) * ITEM_HEIGHT)
  }

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const entryMap = useMemo(() => {
    const m = new Map()
    entries.forEach((e) => m.set(e.id, e))
    return m
  }, [entries])

  const selectedEntries = useMemo(
    () => [...selectedIds].map((id) => entryMap.get(id)).filter(Boolean),
    [selectedIds, entryMap]
  )

  return (
    <section className="history-page" aria-label="Listening history">
      <header className="history-header">
        <h1 className="history-page-title">History</h1>

        <div className="history-tools">
          <button
            type="button"
            className="history-search-trigger"
            onClick={() => setLocalSearchOpen((v) => !v)}
            aria-label="Search history"
            aria-expanded={mobileSearchOpen}
          >
            <Search size={15} />
          </button>

          <div className={`history-search-box ${mobileSearchOpen || query ? 'is-open' : ''}`}>
            <Search size={15} />
            <input
              ref={searchInputRef}
              type="search"
              placeholder="Search history"
              aria-label="Search within history"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setVisibleCount(PAGE_CHUNK)
              }}
            />
            {(query || mobileSearchOpen) && (
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => {
                  setQuery('')
                  setLocalSearchOpen(false)
                  onCloseMobileSearch?.()
                }}
                aria-label="Close history search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="history-action-group">
            <button
              type="button"
              className={`history-header-btn ${isPaused ? 'is-active' : ''}`}
              aria-pressed={isPaused}
              onClick={onTogglePaused}
            >
              {isPaused ? <Play size={15} /> : <Pause size={15} />}
              <span>{isPaused ? 'Resume' : 'Pause'}</span>
            </button>

            {entries.length > 0 && (
              <button
                type="button"
                className="history-header-btn is-danger"
                onClick={() => setConfirmClearOpen(true)}
              >
                <Trash2 size={15} />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {isPaused && (
        <div className="history-paused-banner" role="status">
          <span>History is paused. New plays aren&apos;t being saved.</span>
          <button type="button" onClick={onTogglePaused}>Resume</button>
        </div>
      )}

      {entries.length > 0 && (
        <div className="history-controls-strip">
          <HistoryFilters
            activeFilter={filter}
            onChange={(nextFilter) => {
              setFilter(nextFilter)
              setVisibleCount(PAGE_CHUNK)
            }}
          />
        </div>
      )}

      {entries.length === 0 ? (
        <div className="empty-state history-empty">
          <Clock3 size={34} strokeWidth={1.5} />
          <h2>Nothing here yet</h2>
          <p>Songs you play for at least 30 seconds will show up here.</p>
          <button type="button" className="empty-action-btn" onClick={onBrowseTrending}>
            Browse trending
          </button>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="empty-state history-empty">
          <h3>No matching history</h3>
          <p>Try clearing your filter or search terms.</p>
          <button
            type="button"
            className="empty-action-btn"
            onClick={() => {
              setFilter('all')
              setQuery('')
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div
          ref={listWrapRef}
          className={`history-list-wrap ${shouldVirtualize ? 'is-virtualized' : ''}`}
          onScroll={(e) => {
            if (!shouldVirtualize) return
            setScrollState({
              scrollTop: e.currentTarget.scrollTop,
              height: e.currentTarget.clientHeight || 640
            })
          }}
        >
          {topSpacer > 0 && <div style={{ height: `${topSpacer}px` }} aria-hidden="true" />}

          {renderRows.map((row) =>
            row.type === 'header' ? (
              <div key={row.id} className="history-date-header">
                <span>{row.label}</span>
              </div>
            ) : (
              <HistoryRow
                key={row.id}
                entry={row.entry}
                isCurrentTrack={currentTrackId === row.entry.trackId}
                isPlaying={isPlaying}
                isLiked={Boolean(likedIds?.has(row.entry.trackId))}
                selected={selectedIds.has(row.entry.id)}
                onToggleSelect={toggleSelect}
                onPlayEntry={(ent) => onPlayEntry?.(ent, filteredEntries)}
                onPlayNext={onPlayNext}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
                onToggleLike={onToggleLike}
                onGoToArtist={onGoToArtist}
                onRemoveEntry={(id) => {
                  setSelectedIds((prev) => {
                    if (!prev.has(id)) return prev
                    const next = new Set(prev)
                    next.delete(id)
                    return next
                  })
                  onRemoveEntry?.(id)
                }}
              />
            )
          )}

          {bottomSpacer > 0 && <div style={{ height: `${bottomSpacer}px` }} aria-hidden="true" />}

          {hasMore && (
            <div className="history-load-more">
              <button
                type="button"
                className="np-ghost-pill"
                onClick={() => setVisibleCount((n) => n + PAGE_CHUNK)}
              >
                Load older plays ({filteredEntries.length - loadedEntries.length} more)
              </button>
            </div>
          )}
        </div>
      )}

      {selectedEntries.length > 0 && (
        <div className="history-bulk-bar" role="region" aria-label="Selected history actions">
          <span>{selectedEntries.length} selected</span>
          <div className="history-bulk-actions">
            {onAddToPlaylist && selectedEntries[0] && (
              <button
                type="button"
                onClick={() => {
                  onAddToPlaylist(selectedEntries[0])
                  setSelectedIds(new Set())
                }}
              >
                <FolderPlus size={14} /> Add to playlist
              </button>
            )}
            {onAddToQueue && (
              <button
                type="button"
                onClick={() => {
                  selectedEntries.forEach((e) => onAddToQueue(e))
                  setSelectedIds(new Set())
                }}
              >
                <ListMusic size={14} /> Add to queue
              </button>
            )}
            <button
              type="button"
              className="is-danger"
              onClick={() => {
                onRemoveMany?.([...selectedIds])
                setSelectedIds(new Set())
              }}
            >
              <Trash2 size={14} /> Remove from history
            </button>
            <button type="button" onClick={() => setSelectedIds(new Set())} aria-label="Clear selection">
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmClearOpen}
        title="Clear all listening history?"
        description="This will remove all recorded plays across tabs and cannot be undone."
        confirmLabel="Clear history"
        destructive
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false)
          setSelectedIds(new Set())
          onClearAll?.()
        }}
      />
    </section>
  )
}
