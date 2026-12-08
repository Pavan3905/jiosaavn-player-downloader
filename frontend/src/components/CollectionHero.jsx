import React, { useEffect, useState } from 'react'
import { Play, Shuffle, Download, Loader2, Pencil, Trash2, Check, X, Heart } from 'lucide-react'
import { FALLBACK_COVER, handleImageError } from '../utils/helpers.js'

export function CollectionHero({
  collection,
  onPlayAll,
  onShuffleAll,
  onDownloadAll,
  onCancelDownloadAll,
  isDownloadingAll,
  onRenameCollection,
  onDeleteCollection
}) {
  const [isRenaming, setIsRenaming] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    setIsRenaming(false)
    setConfirmDelete(false)
    setDraftName(collection?.name || '')
  }, [collection?.id, collection?.name])

  if (!collection) return null

  const artwork = collection.image || FALLBACK_COVER
  const kindLabel = collection.type === 'albums'
    ? 'Album'
    : collection.type === 'artists'
      ? 'Artist'
      : collection.type === 'liked'
        ? 'Collection'
        : 'Playlist'

  const metaParts = [
    kindLabel,
    collection.artist,
    collection.year,
    collection.songCount !== undefined
      ? `${collection.songCount} ${collection.songCount === 1 ? 'track' : 'tracks'}`
      : ''
  ].filter(Boolean)

  const submitRename = async (e) => {
    e.preventDefault()
    const clean = draftName.trim()
    if (!clean || !onRenameCollection) return
    const ok = await onRenameCollection(collection.id, clean)
    if (ok !== false) setIsRenaming(false)
  }

  return (
    <section className="collection-hero">
      {artwork && collection.type !== 'liked' && (
        <div
          className="collection-ambient-glow"
          style={{ backgroundImage: `url(${artwork})` }}
          aria-hidden="true"
        />
      )}

      <div className="collection-main">
        <div className={`collection-cover-box ${collection.type === 'artists' ? 'artist-circle' : ''} ${collection.type === 'liked' && !collection.image ? 'is-liked-cover' : ''}`}>
          {collection.type === 'liked' && !collection.image ? (
            <Heart size={46} fill="currentColor" />
          ) : (
            <img src={artwork} alt={collection.name} className="collection-art" onError={handleImageError} />
          )}
        </div>

        <div className="collection-meta">
          <span className="collection-kicker">{kindLabel}</span>
          {isRenaming ? (
            <form className="collection-rename-form" onSubmit={submitRename}>
              <input
                type="text"
                className="collection-rename-input"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                maxLength={80}
                autoFocus
                aria-label="Playlist name"
              />
              <button type="submit" className="btn-collection-icon" title="Save name" aria-label="Save playlist name">
                <Check size={15} />
              </button>
              <button
                type="button"
                className="btn-collection-icon"
                onClick={() => {
                  setIsRenaming(false)
                  setDraftName(collection.name || '')
                }}
                title="Cancel"
                aria-label="Cancel rename"
              >
                <X size={15} />
              </button>
            </form>
          ) : (
            <h1 className="collection-title" title={collection.name}>{collection.name}</h1>
          )}
          <p className="collection-submeta">{metaParts.join(' · ')}</p>

          <div className="collection-actions">
            {collection.songCount > 0 && (
              <>
                <button
                  type="button"
                  className="btn-collection-play"
                  onClick={onPlayAll}
                  aria-label={`Play ${collection.name}`}
                >
                  <Play size={15} fill="currentColor" />
                  <span>Play</span>
                </button>

                <button
                  type="button"
                  className="btn-collection-action"
                  onClick={onShuffleAll}
                  title="Shuffle"
                  aria-label={`Shuffle ${collection.name}`}
                >
                  <Shuffle size={15} />
                  <span>Shuffle</span>
                </button>
              </>
            )}

            {collection.songCount > 0 && onDownloadAll && (
              <button
                type="button"
                className="btn-collection-action"
                onClick={isDownloadingAll ? onCancelDownloadAll : onDownloadAll}
                title={isDownloadingAll ? 'Cancel batch download' : 'Download all tracks'}
                aria-label={isDownloadingAll ? `Cancel downloading ${collection.name}` : `Download all tracks in ${collection.name}`}
              >
                {isDownloadingAll ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                <span>{isDownloadingAll ? 'Cancel' : 'Download'}</span>
              </button>
            )}

            {collection.isCustom && onRenameCollection && !isRenaming && (
              <button
                type="button"
                className="btn-collection-action"
                onClick={() => {
                  setDraftName(collection.name || '')
                  setIsRenaming(true)
                  setConfirmDelete(false)
                }}
                title="Rename playlist"
                aria-label={`Rename ${collection.name}`}
              >
                <Pencil size={14} />
                <span>Rename</span>
              </button>
            )}

            {collection.isCustom && onDeleteCollection && (
              confirmDelete ? (
                <button
                  type="button"
                  className="btn-collection-action is-danger"
                  onClick={() => onDeleteCollection(collection.id)}
                  title="Tap again to delete playlist"
                >
                  <Trash2 size={14} />
                  <span>Delete?</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-collection-action"
                  onClick={() => setConfirmDelete(true)}
                  onBlur={() => setTimeout(() => setConfirmDelete(false), 2500)}
                  title="Delete playlist"
                  aria-label={`Delete ${collection.name}`}
                >
                  <Trash2 size={14} />
                  <span>Delete</span>
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
