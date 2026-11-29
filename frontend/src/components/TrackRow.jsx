import React, { memo } from 'react'
import { Play, Pause, Download, Loader2, ListPlus, ListStart, Check, Heart, FolderPlus, X, MoreHorizontal } from 'lucide-react'
import { formatDuration, FALLBACK_COVER, handleImageError } from '../utils/helpers.js'

export const TrackRow = memo(function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  isBuffering = false,
  hideAlbum = false,
  onPlay,
  onAddToQueue,
  onPlayNextInQueue,
  onDownload,
  onAlbumClick,
  isDownloading,
  isDownloaded = false,
  isLiked = false,
  onToggleLike,
  onAddToPlaylist,
  onRemoveFromPlaylist
}) {
  const albumClickable = Boolean(track.album?.id)

  return (
    <div className={`track-row ${isCurrent ? 'playing' : ''} ${hideAlbum ? 'no-album' : ''}`}>
      <div className="track-idx">
        {isCurrent && isBuffering ? (
          <Loader2 size={14} className="spin" />
        ) : isCurrent && isPlaying ? (
          <div className="now-playing-wave" title="Playing">
            <span className="wave-bar bar-1" />
            <span className="wave-bar bar-2" />
            <span className="wave-bar bar-3" />
          </div>
        ) : (
          <span>{index + 1}</span>
        )}
        <button
          type="button"
          className="play-trigger"
          onClick={() => onPlay(track, index)}
          title={isCurrent && isPlaying ? 'Pause' : 'Play'}
          aria-label={isCurrent && isPlaying ? `Pause ${track.name}` : `Play ${track.name}`}
        >
          {isCurrent && isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        </button>
      </div>

      <button type="button" className="track-main" onClick={() => onPlay(track, index)} aria-label={`Play ${track.name} by ${track.artist}`}>
        <img
          className="track-thumb"
          src={track.image || FALLBACK_COVER}
          alt={`${track.name} artwork`}
          loading="lazy"
          decoding="async"
          onError={handleImageError}
        />
        <div className="track-info">
          <div className="track-title">
            <span>{track.name}</span>
            {track.explicitContent && <span className="explicit-tag" title="Explicit">E</span>}
          </div>
          <div className="track-subtitle">
            <span>{track.artist}</span>
            <span className="mobile-dur-tag"> · {formatDuration(track.duration)}</span>
          </div>
        </div>
      </button>

      {!hideAlbum && (
        <button
          type="button"
          className={`track-album ${albumClickable ? 'clickable' : ''}`}
          title={albumClickable ? `View ${track.album?.name || 'Album'}` : ''}
          onClick={() => albumClickable && onAlbumClick(track.album.id)}
          disabled={!albumClickable}
        >
          {track.album?.name || 'Single'}
        </button>
      )}

      <div className="track-duration">{formatDuration(track.duration)}</div>

      <div className="track-actions">
        {onPlayNextInQueue && (
          <button
            type="button"
            className="row-action-btn row-queue-btn"
            onClick={(e) => {
              e.stopPropagation()
              onPlayNextInQueue(track)
            }}
            title="Play next"
            aria-label={`Play ${track.name} next`}
          >
            <ListStart size={15} />
          </button>
        )}
        {onAddToQueue && (
          <button
            type="button"
            className="row-action-btn row-queue-btn"
            onClick={(e) => {
              e.stopPropagation()
              onAddToQueue(track)
            }}
            title="Add to queue"
            aria-label={`Add ${track.name} to queue`}
          >
            <ListPlus size={15} />
          </button>
        )}
        {onToggleLike && (
          <button
            type="button"
            className={`row-action-btn heart-btn ${isLiked ? 'is-liked' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              onToggleLike(track)
            }}
            title={isLiked ? 'Unlike' : 'Like song'}
            aria-label={isLiked ? `Unlike ${track.name}` : `Like ${track.name}`}
          >
            <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
          </button>
        )}
        {onAddToPlaylist && (
          <button
            type="button"
            className="row-action-btn"
            onClick={(e) => {
              e.stopPropagation()
              onAddToPlaylist(track)
            }}
            title="Add to playlist"
            aria-label={`Add ${track.name} to playlist`}
          >
            <FolderPlus size={15} />
          </button>
        )}
        {onRemoveFromPlaylist && (
          <button
            type="button"
            className="row-action-btn row-remove-btn"
            onClick={(e) => {
              e.stopPropagation()
              onRemoveFromPlaylist(track)
            }}
            title="Remove from playlist"
            aria-label={`Remove ${track.name} from playlist`}
          >
            <X size={15} />
          </button>
        )}
        <button
          type="button"
          className={`row-action-btn ${isDownloaded ? 'is-saved' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            onDownload(track)
          }}
          disabled={isDownloading}
          title={isDownloading ? 'Downloading...' : isDownloaded ? 'Saved in session (tap to save again)' : 'Download M4A'}
          aria-label={`Download ${track.name}`}
        >
          {isDownloading ? <Loader2 size={15} className="spin" /> : isDownloaded ? <Check size={15} /> : <Download size={15} />}
        </button>
        {onToggleLike && (
          <button
            type="button"
            className={`row-action-btn heart-btn track-mobile-like ${isLiked ? 'is-liked' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              onToggleLike(track)
            }}
            aria-label={isLiked ? `Unlike ${track.name}` : `Like ${track.name}`}
            title={isLiked ? 'Unlike' : 'Like'}
          >
            <Heart size={17} fill={isLiked ? 'currentColor' : 'none'} />
          </button>
        )}
        <details className="track-mobile-menu">
          <summary className="row-action-btn" aria-label={`More actions for ${track.name}`} title="More actions">
            <MoreHorizontal size={18} />
          </summary>
          <div className="track-mobile-menu-panel" role="group" aria-label={`Actions for ${track.name}`}>
            {onPlayNextInQueue && (
              <button type="button" onClick={(e) => {
                e.currentTarget.closest('details').open = false
                onPlayNextInQueue(track)
              }}>
                <ListStart size={17} /><span>Play next</span>
              </button>
            )}
            {onAddToQueue && (
              <button type="button" onClick={(e) => {
                e.currentTarget.closest('details').open = false
                onAddToQueue(track)
              }}>
                <ListPlus size={17} /><span>Add to queue</span>
              </button>
            )}
            {onAddToPlaylist && (
              <button type="button" onClick={(e) => {
                e.currentTarget.closest('details').open = false
                onAddToPlaylist(track)
              }}>
                <FolderPlus size={17} /><span>Add to playlist</span>
              </button>
            )}
            {onRemoveFromPlaylist && (
              <button type="button" onClick={(e) => {
                e.currentTarget.closest('details').open = false
                onRemoveFromPlaylist(track)
              }}>
                <X size={17} /><span>Remove from playlist</span>
              </button>
            )}
            <button type="button" disabled={isDownloading} onClick={(e) => {
              e.currentTarget.closest('details').open = false
              onDownload(track)
            }}>
              {isDownloading ? <Loader2 size={17} className="spin" /> : isDownloaded ? <Check size={17} /> : <Download size={17} />}
              <span>{isDownloading ? 'Downloading…' : isDownloaded ? 'Saved in session' : 'Download'}</span>
            </button>
          </div>
        </details>
      </div>
    </div>
  )
})
