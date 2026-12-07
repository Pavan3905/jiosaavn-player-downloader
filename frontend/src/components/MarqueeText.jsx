import React, { useLayoutEffect, useRef, useState } from 'react'

export function MarqueeText({ text = '', children, as: Tag = 'span', className = '', ...props }) {
  const wrapRef = useRef(null)
  const textRef = useRef(null)
  const lastShiftRef = useRef(0)
  const [shift, setShift] = useState(0)

  useLayoutEffect(() => {
    const wrap = wrapRef.current
    const inner = textRef.current
    if (!wrap || !inner) return undefined

    let rafId = 0
    const measure = () => {
      const overflow = Math.ceil(inner.scrollWidth - wrap.clientWidth)
      const next = overflow > 2 ? overflow : 0
      if (next !== lastShiftRef.current) {
        lastShiftRef.current = next
        setShift(next)
      }
    }

    rafId = requestAnimationFrame(measure)

    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(wrap)
    observer.observe(inner)
    return () => {
      cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [text])

  const scrolling = shift > 0
  const style = scrolling
    ? {
        '--marquee-dx': `-${shift}px`,
        '--marquee-dur': `${Math.max(7, Math.min(18, shift / 20 + 5)).toFixed(1)}s`
      }
    : undefined

  return (
    <Tag ref={wrapRef} className={`marquee-wrap ${scrolling ? 'is-scrolling' : ''} ${className}`} {...props}>
      <span ref={textRef} className="marquee-inner" style={style}>
        {children ?? text}
      </span>
    </Tag>
  )
}
