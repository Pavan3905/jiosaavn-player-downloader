import React, { useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, X } from 'lucide-react'

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function BottomSheet({
  isOpen = false,
  title = '',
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
  const closeBtnRef = useRef(null)
  const wasOpenRef = useRef(false)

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
        closeBtnRef.current?.focus()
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

  if (!isOpen) return null

  const handleDragStart = (e) => {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return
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

      const elapsed = Math.max(1, Date.now() - startTime)
      const velocity = latestDy / elapsed

      if (snap === 'full') {
        if (latestDy > 140 || velocity > 0.75) {
          setSnap('half')
        }
      } else if (latestDy < -75 || velocity < -0.55) {
        if (allowFullScreen) setSnap('full')
      } else if (latestDy > 95 || velocity > 0.55) {
        onClose?.()
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  return (
    <div className="np-sheet-backdrop" onClick={onClose} role="presentation">
      <section
        ref={sheetRef}
        className={`np-bottom-sheet snap-${snap} ${isDragging ? 'is-dragging' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Details sheet'}
        style={dragY ? { transform: `translate3d(0, ${dragY}px, 0)` } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="np-sheet-handle-zone"
          onPointerDown={handleDragStart}
          aria-hidden="true"
        >
          <span className="np-sheet-handle" />
        </div>

        <div className="np-sheet-header">
          <h3 className="np-sheet-title">{title}</h3>
          <div className="np-sheet-actions">
            {allowFullScreen && (
              <button
                type="button"
                className="np-icon-btn np-sheet-icon-btn"
                onClick={() => setSnap((s) => (s === 'full' ? 'half' : 'full'))}
                aria-label={snap === 'full' ? 'Collapse sheet' : 'Expand lyrics full screen'}
                title={snap === 'full' ? 'Half screen' : 'Full screen'}
              >
                {snap === 'full' ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
              </button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              className="np-icon-btn np-sheet-icon-btn"
              onClick={onClose}
              aria-label={`Close ${title || 'sheet'}`}
              title="Close"
            >
              <X size={19} />
            </button>
          </div>
        </div>

        <div className="np-sheet-content">{children}</div>
      </section>
    </div>
  )
}
