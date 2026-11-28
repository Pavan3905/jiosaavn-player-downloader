import React, { useLayoutEffect, useRef, useState } from 'react'

export function MarqueeText({ text = '', as: Tag = 'span', className = '' }) {
  const wrapRef = useRef(null)
  const textRef = useRef(null)
  const [shift, setShift] = useState(0)

  useLayoutEffect(() => {
    const wrap = wrapRef.current
    const inner = textRef.current
    if (!wrap || !inner) return

    const measure = () => {
      const overflow = Math.ceil(inner.scrollWidth - wrap.clientWidth)
      setShift(overflow > 2 ? overflow : 0)
    }

    measure()

    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(wrap)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [text])

  const scrolling = shift > 0
  const style = scrolling
    ? {
        '--marquee-dx': `-${shift}px`,
        '--marquee-dur': `${Math.max(7, Math.min(18, shift / 20 + 5)).toFixed(1)}s`
      }
    : undefined

  return (
    <Tag ref={wrapRef} className={`marquee-wrap ${scrolling ? 'is-scrolling' : ''} ${className}`}>
      <span ref={textRef} className="marquee-inner" style={style}>
        {text}
      </span>
    </Tag>
  )
}
