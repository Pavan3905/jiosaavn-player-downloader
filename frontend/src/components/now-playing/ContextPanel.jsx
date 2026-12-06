import React from 'react'
import { FileText, ListMusic } from 'lucide-react'
import { LyricsView } from './LyricsView.jsx'
import { QueueView } from './QueueView.jsx'

export function ContextPanel({
  activeTab = 'lyrics',
  onChangeTab,
  track,
  audioRef,
  active = true,
  onSeek,
  onCopyLyrics,
  queue = [],
  currentIndex = -1,
  isPlaying = false,
  onSelectTrack,
  onRemoveTrack,
  onClearUpcoming,
  onReorderQueue,
  onPlayNextInQueue,
  onAddToPlaylist
}) {
  const upNextCount = currentIndex >= 0 ? Math.max(0, queue.length - currentIndex - 1) : queue.length

  return (
    <section className="np-context-panel" aria-label="Lyrics and queue">
      <div className="np-segmented-tabs" role="tablist" aria-label="Context panel">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'lyrics'}
          className={`np-segmented-tab ${activeTab === 'lyrics' ? 'is-active' : ''}`}
          onClick={() => onChangeTab?.('lyrics')}
          aria-label="Lyrics"
          title="Lyrics"
        >
          <FileText size={17} aria-hidden="true" />
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'queue'}
          className={`np-segmented-tab ${activeTab === 'queue' ? 'is-active' : ''}`}
          onClick={() => onChangeTab?.('queue')}
          aria-label={`Queue${upNextCount ? `, ${upNextCount} tracks` : ''}`}
          title="Queue"
        >
          <ListMusic size={17} aria-hidden="true" />
          {upNextCount > 0 && <span className="np-tab-count">{upNextCount}</span>}
        </button>
      </div>

      <div className="np-context-body" role="tabpanel">
        {activeTab === 'lyrics' ? (
          <LyricsView
            track={track}
            audioRef={audioRef}
            active={active && activeTab === 'lyrics'}
            onSeek={onSeek}
            onCopyLyrics={onCopyLyrics}
          />
        ) : (
          <QueueView
            queue={queue}
            currentIndex={currentIndex}
            currentTrack={track}
            isPlaying={isPlaying}
            onSelectTrack={onSelectTrack}
            onRemoveTrack={onRemoveTrack}
            onClearUpcoming={onClearUpcoming}
            onReorderQueue={onReorderQueue}
            onPlayNextInQueue={onPlayNextInQueue}
            onAddToPlaylist={onAddToPlaylist}
          />
        )}
      </div>
    </section>
  )
}
