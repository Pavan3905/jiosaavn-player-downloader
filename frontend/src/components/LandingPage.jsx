import React from 'react'
import {
  Music2,
  Sun,
  Moon,
  ArrowRight,
  Disc3,
  FileText,
  Heart,
  Download,
  Sparkles
} from 'lucide-react'

const FEATURES = [
  {
    icon: Disc3,
    title: '320kbps pure audio',
    desc: 'Stream crisp AAC playback with gapless queue, shuffle, repeat, and gradual sleep fade.'
  },
  {
    icon: FileText,
    title: 'Synced meditative lyrics',
    desc: 'Time-aligned lyrics glide softly across an uncluttered backdrop as each track breathes.'
  },
  {
    icon: Heart,
    title: 'Personal playlists & likes',
    desc: 'Curate custom playlists and save favorite songs synced seamlessly to your account.'
  },
  {
    icon: Download,
    title: 'Tagged M4A offline saves',
    desc: 'Download tracks directly with embedded high-resolution cover art, artist, and album tags.'
  }
]

export function LandingPage({ theme, onToggleTheme, onOpenAuth }) {
  return (
    <div className="landing-shell">
      <div className="landing-aura" aria-hidden="true" />

      <header className="landing-nav">
        <div className="landing-brand">
          <span className="brand-dot"><Music2 size={16} /></span>
          <span className="brand-text-always">music</span>
        </div>

        <div className="landing-nav-actions">
          <button
            type="button"
            className="theme-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            type="button"
            className="landing-btn-ghost"
            onClick={() => onOpenAuth('signin')}
          >
            Sign in
          </button>
          <button
            type="button"
            className="landing-btn-primary"
            onClick={() => onOpenAuth('signup')}
          >
            Get started
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <span className="landing-eyebrow">
            <Sparkles size={13} />
            <span>Minimalist listening space</span>
          </span>

          <h1 className="landing-title">
            Pure sound.
            <br />
            Zero visual noise.
          </h1>

          <p className="landing-subtitle">
            An unhurried music sanctuary for 320kbps playback, time-synced lyrics,
            cloud playlists, and clean M4A downloads.
          </p>

          <div className="landing-cta-row">
            <button
              type="button"
              className="landing-cta-primary"
              onClick={() => onOpenAuth('signup')}
            >
              <span>Start listening</span>
              <ArrowRight size={16} />
            </button>
            <button
              type="button"
              className="landing-cta-secondary"
              onClick={() => onOpenAuth('signin')}
            >
              I already have an account
            </button>
          </div>

          <div className="landing-preview" aria-hidden="true">
            <div className="landing-orb">
              <span className="orb-ring r1" />
              <span className="orb-ring r2" />
              <span className="orb-core">
                <Music2 size={24} />
              </span>
            </div>
            <div className="landing-preview-meta">
              <div className="landing-preview-kicker">Ambient · 320kbps AAC</div>
              <div className="landing-preview-name">Quiet Focus & Late Night Sessions</div>
              <div className="landing-wave">
                <span /><span /><span /><span /><span /><span />
              </div>
            </div>
            <div className="landing-preview-pill">Synced Lyrics</div>
          </div>
        </section>

        <section className="landing-features" aria-label="App highlights">
          {FEATURES.map(({ icon: Icon, title, desc }) => (
            <article key={title} className="landing-feature-card">
              <div className="landing-feature-icon">
                <Icon size={18} />
              </div>
              <h2>{title}</h2>
              <p>{desc}</p>
            </article>
          ))}
        </section>
      </main>

      <footer className="landing-footer">
        <span>music — Quiet, tactile listening.</span>
        <button type="button" className="landing-footer-link" onClick={() => onOpenAuth('signin')}>
          Sign in to continue
        </button>
      </footer>
    </div>
  )
}
