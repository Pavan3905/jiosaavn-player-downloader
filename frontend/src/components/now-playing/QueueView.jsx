import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ListMusic, Music2 } from 'lucide-react'
import { formatDuration } from '../../utils/helpers.js'
import { QueueRow } from './QueueRow.jsx'

const ROW_HEIGHT = 64
const VIRTUALIZE_THRESHOLD = 100
const OVERSCAN = 6

export function QueueView({
  queue = [],
  currentIndex = -1,
  currentTrack = null,
  isPlaying = false,
  onSelectTrack,
  onRemoveTrack,
  onClearUpcoming,
  onReorderQueue,
  onPlayNextInQueue,
  onAddToPlaylist
}) {
  const listRef = useRef(null)
  const rowElsRef = useRef(new Map())
  const [dragState, setDragState] = useState(null) // { fromGlobalIdx, targetGlobalIdx }
  const [scrollState, setScrollState] = useState({ scrollTop: 0, height: 420 })
  const [announcement, setAnnouncement] = useState('')

  const activeTrack =
    (currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null) || currentTrack

  const upcomingEntries = useMemo(() => {
    const start = currentIndex >= 0 ? currentIndex + 1 : 0
    const seen = new Map()
    return queue.slice(start).map((track, offset) => {
      const globalIdx = start + offset
      const count = (seen.get(track.id) || 0) + 1
      seen.set(track.id, count)
      return {
        track,
        globalIdx,
        offset,
        stableKey: `${track.id}#${count}`
      }
    })
  }, [queue, currentIndex])

  const shouldVirtualize = upcomingEntries.length > VIRTUALIZE_THRESHOLD && !dragState

  useEffect(() => {
    const el = listRef.current
    if (!el || upcomingEntries.length <= VIRTUALIZE_THRESHOLD) return
    const updateSize = () => {
      setScrollState((prev) => ({ ...prev, height: el.clientHeight || 420 }))
    }
    updateSize()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize)
      ro.observe(el)
      return () => ro.disconnect()
    }
  }, [upcomingEntries.length])

  const handleRowRef = useCallback((globalIdx, el) => {
    if (el) rowElsRef.current.set(globalIdx, el)
    else rowElsRef.current.delete(globalIdx)
  }, [])

  const handleDragStart = useCallback(
    (fromGlobalIdx, e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return
      e.preventDefault()

      let currentTargetIdx = fromGlobalIdx
      setDragState({ fromGlobalIdx, targetGlobalIdx: fromGlobalIdx })

      const computeTargetIndex = (clientY) => {
        const listEl = listRef.current
        if (listEl) {
          const listRect = listEl.getBoundingClientRect()
          if (clientY < listRect.top + 36) listEl.scrollTop -= 10
          else if (clientY > listRect.bottom - 36) listEl.scrollTop += 10
        }

        const startGlobal = currentIndex >= 0 ? currentIndex + 1 : 0
        const maxGlobal = queue.length - 1
        let bestIdx = fromGlobalIdx

        for (let g = startGlobal; g <= maxGlobal; g++) {
          const rowEl = rowElsRef.current.get(g)
          if (!rowEl) continue
          const r = rowEl.getBoundingClientRect()
          const mid = r.top + r.height / 2
          if (clientY < mid) {
            bestIdx = g > fromGlobalIdx ? g - 1 : g
            return Math.max(startGlobal, Math.min(maxGlobal, bestIdx))
          }
          bestIdx = g
        }
        return Math.max(startGlobal, Math.min(maxGlobal, bestIdx))
      }

      const onMove = (moveEvent) => {
        const nextTarget = computeTargetIndex(moveEvent.clientY)
        if (nextTarget !== currentTargetIdx) {
          currentTargetIdx = nextTarget
          setDragState({ fromGlobalIdx, targetGlobalIdx: nextTarget })
        }
      }

      const onEnd = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onEnd)
        window.removeEventListener('pointercancel', onEnd)
        setDragState(null)
        if (currentTargetIdx !== fromGlobalIdx) {
          const movedTrack = queue[fromGlobalIdx]
          onReorderQueue?.(fromGlobalIdx, currentTargetIdx)
          if (movedTrack?.name) {
            setAnnouncement(`Moved ${movedTrack.name} in queue`)
          }
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onEnd)
      window.addEventListener('pointercancel', onEnd)
    },
    [currentIndex, queue, onReorderQueue]
  )

  const handleMoveStep = useCallback(
    (globalIdx, delta) => {
      const targetIdx = globalIdx + delta
      const minUpcoming = currentIndex >= 0 ? currentIndex + 1 : 0
      if (targetIdx < minUpcoming || targetIdx >= queue.length) return
      const movedTrack = queue[globalIdx]
      onReorderQueue?.(globalIdx, targetIdx)
      if (movedTrack?.name) {
        setAnnouncement(`Moved ${movedTrack.name} ${delta < 0 ? 'up' : 'down'} in queue`)
      }
    },
    [currentIndex, queue, onReorderQueue]
  )

  const handleMoveToTopOfUpcoming = useCallback(
    (track, globalIdx) => {
      const insertAt = currentIndex >= 0 ? currentIndex + 1 : 0
      if (onReorderQueue && globalIdx > insertAt) {
        onReorderQueue(globalIdx, insertAt)
      } else {
        onPlayNextInQueue?.(track)
      }
    },
    [currentIndex, onReorderQueue, onPlayNextInQueue]
  )

  const minUpcomingIdx = currentIndex >= 0 ? currentIndex + 1 : 0
  const maxUpcomingIdx = queue.length - 1

  let visibleEntries = upcomingEntries
  let topPad = 0
  let bottomPad = 0
  if (shouldVirtualize) {
    const startOffset = Math.max(0, Math.floor(scrollState.scrollTop / ROW_HEIGHT) - OVERSCAN)
    const visibleCount = Math.ceil(scrollState.height / ROW_HEIGHT) + OVERSCAN * 2
    const endOffset = Math.min(upcomingEntries.length, startOffset + visibleCount)
    visibleEntries = upcomingEntries.slice(startOffset, endOffset)
    topPad = startOffset * ROW_HEIGHT
    bottomPad = Math.max(0, (upcomingEntries.length - endOffset) * ROW_HEIGHT)
  }

  return (
    <div className="np-queue-view">
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      {activeTrack && (
        <section className="np-now-section" aria-label="Now playing track">
          <div className="np-queue-section-head">
            <span className="np-queue-heading">Now playing</span>
          </div>

          <button
            type="button"
            className="np-now-row"
            onClick={() => currentIndex >= 0 && onSelectTrack?.(currentIndex)}
            aria-label={`${activeTrack.name} by ${activeTrack.artist}, now playing`}
          >
            <div className="np-queue-thumb-wrap">
              {activeTrack.image ? (
                <img src={activeTrack.image} alt="" className="np-queue-thumb" />
              ) : (
                <div className="np-queue-thumb-fallback" aria-hidden="true">
                  <Music2 size={16} />
                </div>
              )}
            </div>

            <div className="np-queue-info">
              <span className="np-queue-title is-current">{activeTrack.name}</span>
              <span className="np-queue-artist">{activeTrack.artist}</span>
            </div>

            <div className={`np-eq-bars ${isPlaying ? 'is-playing' : ''}`} aria-hidden="true">
              <span />
              <span />
              <span />
            </div>

            <span className="np-queue-duration">{formatDuration(activeTrack.duration)}</span>
          </button>
        </section>
      )}

      <div className="np-queue-section-head">
        <span className="np-queue-heading">Up next · {upcomingEntries.length}</span>
        {upcomingEntries.length > 0 && onClearUpcoming && (
          <button type="button" className="np-clear-queue-btn" onClick={onClearUpcoming}>
            Clear
          </button>
        )}
      </div>

      <div
        ref={listRef}
        className="np-queue-scroll"
        onScroll={(e) => {
          if (upcomingEntries.length <= VIRTUALIZE_THRESHOLD) return
          setScrollState({
            scrollTop: e.currentTarget.scrollTop,
            height: e.currentTarget.clientHeight || 420
          })
        }}
      >
        {upcomingEntries.length === 0 ? (
          <div className="np-queue-empty">
            <ListMusic size={28} strokeWidth={1.5} />
            <p>Your queue is empty</p>
          </div>
        ) : (
          <div className="np-queue-list">
            {topPad > 0 && <div style={{ height: `${topPad}px`, flexShrink: 0 }} aria-hidden="true" />}

            {visibleEntries.map(({ track, globalIdx, stableKey }) => {
              const isDragging = dragState?.fromGlobalIdx === globalIdx
              let dropIndicator = null
              if (dragState && dragState.targetGlobalIdx === globalIdx && dragState.fromGlobalIdx !== globalIdx) {
                dropIndicator = dragState.targetGlobalIdx < dragState.fromGlobalIdx ? 'before' : 'after'
              }

              return (
                <QueueRow
                  key={stableKey}
                  track={track}
                  queueIndex={globalIdx}
                  canMoveUp={globalIdx > minUpcomingIdx}
                  canMoveDown={globalIdx < maxUpcomingIdx}
                  isDragging={isDragging}
                  dropIndicator={dropIndicator}
                  onSelectTrack={onSelectTrack}
                  onPlayNextInQueue={handleMoveToTopOfUpcoming}
                  onMoveUp={(idx) => handleMoveStep(idx, -1)}
                  onMoveDown={(idx) => handleMoveStep(idx, 1)}
                  onAddToPlaylist={onAddToPlaylist}
                  onRemoveTrack={onRemoveTrack}
                  onDragStart={handleDragStart}
                  rowRefCallback={handleRowRef}
                />
              )
            })}

            {bottomPad > 0 && <div style={{ height: `${bottomPad}px`, flexShrink: 0 }} aria-hidden="true" />}
          </div>
        )}
      </div>
    </div>
  )
}
