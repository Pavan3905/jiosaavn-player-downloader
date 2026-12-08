import { useCallback, useEffect, useMemo, useState } from 'react'

/**
 * Lightweight fixed-height list virtualizer supporting either a scrollable element (`containerRef`)
 * or the document viewport (`mode: 'window'`). Keeps DOM size small for large collections, queues, and search lists.
 */
export function useVirtualList({
  items = [],
  itemHeight = 64,
  overscan = 6,
  threshold = 60,
  containerRef = null,
  mode = 'container'
}) {
  const virtualized = items.length >= threshold
  const [viewport, setViewport] = useState({ scrollTop: 0, height: 640 })

  const syncMeasurements = useCallback(() => {
    if (!virtualized || typeof window === 'undefined') return
    if (mode === 'window') {
      const containerEl = containerRef?.current
      const rectTop = containerEl ? containerEl.getBoundingClientRect().top + window.scrollY : 0
      const scrollTop = Math.max(0, window.scrollY - rectTop)
      setViewport((prev) => {
        if (Math.abs(prev.scrollTop - scrollTop) < 8 && Math.abs(prev.height - window.innerHeight) < 8) {
          return prev
        }
        return { scrollTop, height: window.innerHeight || 640 }
      })
      return
    }
    const el = containerRef?.current
    if (!el) return
    setViewport((prev) => {
      const h = el.clientHeight || 480
      const st = el.scrollTop || 0
      if (Math.abs(prev.scrollTop - st) < 8 && Math.abs(prev.height - h) < 8) return prev
      return { scrollTop: st, height: h }
    })
  }, [containerRef, mode, virtualized])

  useEffect(() => {
    if (!virtualized) return undefined
    syncMeasurements()

    if (mode === 'window') {
      window.addEventListener('scroll', syncMeasurements, { passive: true })
      window.addEventListener('resize', syncMeasurements, { passive: true })
      return () => {
        window.removeEventListener('scroll', syncMeasurements)
        window.removeEventListener('resize', syncMeasurements)
      }
    }

    const el = containerRef?.current
    if (!el) return undefined
    let ro = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncMeasurements)
      ro.observe(el)
    }
    el.addEventListener('scroll', syncMeasurements, { passive: true })
    return () => {
      el.removeEventListener('scroll', syncMeasurements)
      ro?.disconnect()
    }
  }, [containerRef, mode, syncMeasurements, virtualized])

  const onScroll = useCallback((e) => {
    if (!virtualized || mode === 'window') return
    const target = e.currentTarget
    setViewport((prev) => ({
      scrollTop: target.scrollTop,
      height: target.clientHeight || prev.height
    }))
  }, [mode, virtualized])

  return useMemo(() => {
    if (!virtualized) {
      return {
        virtualized: false,
        totalHeight: 0,
        offsetTop: 0,
        startIndex: 0,
        endIndex: items.length,
        visibleItems: items,
        onScroll
      }
    }
    const startIndex = Math.max(0, Math.floor(viewport.scrollTop / itemHeight) - overscan)
    const visibleCount = Math.ceil((viewport.height || 640) / itemHeight) + overscan * 2
    const endIndex = Math.min(items.length, startIndex + visibleCount)
    return {
      virtualized: true,
      totalHeight: items.length * itemHeight,
      offsetTop: startIndex * itemHeight,
      startIndex,
      endIndex,
      visibleItems: items.slice(startIndex, endIndex),
      onScroll
    }
  }, [itemHeight, items, onScroll, overscan, viewport.height, viewport.scrollTop, virtualized])
}
