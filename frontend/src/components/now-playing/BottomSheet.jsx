import React, { useCallback, useEffect, useRef, useState } from 'react'

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function BottomSheet({
  isOpen = false,
  title = '',
  showHeader = false,
  allowFullScreen = false,
  initialSnap = 'half', // 'half' | 'full'
  onClose,
  restoreFocusRef,
  children
}) {
  const [snap, setSnap] = useState(initialSnap)
  const [dragY, setDragY] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const sheetRef = useRef(null)
  const wasOpenRef = useRef(false)
  const touchSwipeRef = useRef(null)

  useEffect(() => {
    if (isOpen) {
      setSnap(initialSnap)
      setDragY(0)
      setIsDragging(false)
    }
  }, [isOpen, initialSnap, title])

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true
      requestAnimationFrame(() => {
        sheetRef.current?.focus({ preventScroll: true })
      })
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false
      restoreFocusRef?.current?.focus?.()
    }
  }, [isOpen, restoreFocusRef])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
        return
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const focusables = [...sheetRef.current.querySelectorAll(FOCUSABLE_SELECTOR)]
        if (!focusables.length) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, onClose])

  const finishSwipe = useCallback((latestDy, elapsed) => {
    const velocity = latestDy / Math.max(1, elapsed)
    if (snap === 'full') {
      if (latestDy > 240 || velocity > 1.15) {
        onClose?.()
      } else if (latestDy > 95 || velocity > 0.55) {
        setSnap('half')
      }
    } else if (latestDy < -75 || velocity < -0.55) {
      if (allowFullScreen) setSnap('full')
    } else if (latestDy > 95 || velocity > 0.55) {
      onClose?.()
    }
  }, [allowFullScreen, onClose, snap])

  if (!isOpen) return null

  const handleDragStart = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return
    if (e.target?.closest?.('button, input, a, .np-queue-drag-handle')) return
    const startY = e.clientY
    const startTime = Date.now()
    let latestDy = 0
    setIsDragging(true)

    const onMove = (moveEvent) => {
      const dy = moveEvent.clientY - startY
      latestDy = dy
      setDragY(dy > 0 ? dy : dy * 0.25)
    }

    const onEnd = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      setIsDragging(false)
      setDragY(0)
      finishSwipe(latestDy, Date.now() - startTime)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) return
    if (e.target?.closest?.('button, input, a, .np-sheet-handle-zone, .np-queue-drag-handle')) return
    const scroller = e.target?.closest?.('.np-lyrics-scroll, .np-queue-scroll, .device-picker-body')
    if (scroller && scroller.scrollTop > 1) return
    touchSwipeRef.current = {
      startY: e.touches[0].clientY,
      startTime: Date.now(),
      inScroller: Boolean(scroller),
      active: false,
      latestDy: 0
    }
  }

  const handleTouchMove = (e) => {
    const st = touchSwipeRef.current
    if (!st || e.touches.length !== 1) return
    const dy = e.touches[0].clientY - st.startY
    if (!st.active) {
      if (Math.abs(dy) < 10) return
      if (st.inScroller && dy < 0 && snap === 'full') {
        touchSwipeRef.current = null
        return
      }
      if (st.inScroller && dy < 0 && !allowFullScreen) {
        touchSwipeRef.current = null
        return
      }
      st.active = true
      setIsDragging(true)
    }
    st.latestDy = dy
    setDragY(dy > 0 ? dy : dy * 0.25)
  }

  const handleTouchEnd = () => {
    const st = touchSwipeRef.current
    touchSwipeRef.current = null
    if (!st || !st.active) return
    setIsDragging(false)
    setDragY(0)
    finishSwipe(st.latestDy, Date.now() - st.startTime)
  }

  return (
    <div className="np-sheet-backdrop" onClick={onClose} role="presentation">
      <section
        ref={sheetRef}
        tabIndex={-1}
        className={`np-bottom-sheet snap-${snap} ${isDragging ? 'is-dragging' : ''} ${showHeader ? 'has-header' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Details sheet'}
        style={dragY ? { transform: `translate3d(0, ${dragY}px, 0)` } : undefined}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <div
          className="np-sheet-handle-zone"
          onPointerDown={handleDragStart}
          aria-hidden="true"
        >
          <span className="np-sheet-handle" />
        </div>

        {showHeader && (
          <div className="np-sheet-header" onPointerDown={handleDragStart}>
            <h3 className="np-sheet-title">{title}</h3>
          </div>
        )}

        <div className="np-sheet-content">{children}</div>
      </section>
    </div>
  )
}
