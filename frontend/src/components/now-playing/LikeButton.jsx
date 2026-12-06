import React, { useEffect, useRef, useState } from 'react'
import { Heart } from 'lucide-react'

export function LikeButton({ isLiked = false, onToggle }) {
  const [popping, setPopping] = useState(false)
  const timerRef = useRef(0)

  useEffect(() => {
    return () => clearTimeout(timerRef.current)
  }, [])

  const handleClick = () => {
    if (!onToggle) return
    onToggle()
    setPopping(false)
    clearTimeout(timerRef.current)
    requestAnimationFrame(() => {
      setPopping(true)
      timerRef.current = setTimeout(() => setPopping(false), 380)
    })
  }

  return (
    <button
      type="button"
      className={`np-icon-btn np-like-btn ${isLiked ? 'is-liked' : ''} ${popping ? 'is-popping' : ''}`}
      onClick={handleClick}
      aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
      aria-pressed={isLiked}
      title={isLiked ? 'Liked (L)' : 'Like (L)'}
    >
      <Heart size={20} fill={isLiked ? 'currentColor' : 'none'} />
    </button>
  )
}
