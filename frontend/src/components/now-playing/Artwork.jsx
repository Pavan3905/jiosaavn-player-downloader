import React, { useEffect, useState } from 'react'
import { Music2 } from 'lucide-react'

export function Artwork({ coverSrc, altText, isPlaying = false }) {
  const [failed, setFailed] = useState(!coverSrc)

  useEffect(() => {
    setFailed(!coverSrc)
  }, [coverSrc])

  return (
    <div className={`np-artwork-frame ${isPlaying ? 'is-playing' : ''}`}>
      <div className="np-artwork-glow" aria-hidden="true" />
      <div className="np-artwork-surface">
        {failed ? (
          <div className="np-artwork-fallback" aria-label={altText || 'Album cover unavailable'}>
            <Music2 size={56} strokeWidth={1.5} />
          </div>
        ) : (
          <img
            src={coverSrc}
            alt={altText}
            className="np-artwork-img"
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </div>
  )
}
