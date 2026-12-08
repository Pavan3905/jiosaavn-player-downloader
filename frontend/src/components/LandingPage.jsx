import React from 'react'
import { ArrowRight, Laptop, Moon, Music2, Sun } from 'lucide-react'
import '../styles/landing-auth.css'

export function LandingPage({ themePreference = 'system', onSelectTheme, onOpenAuth, onPreloadAuth }) {
  const openAuth = (mode) => {
    onPreloadAuth?.()
    onOpenAuth(mode)
  }

  return (
    <div className="landing-shell">
      <a className="skip-to-content" href="#landing-main">Skip to content</a>
      <header className="landing-nav">
        <a className="landing-brand" href="#" aria-label="music home">
          <span className="brand-dot"><Music2 size={16} aria-hidden="true" /></span>
          <span className="brand-text-always">music</span>
        </a>
        <button type="button" className="landing-btn-ghost" onClick={() => openAuth('signin')}>
          Sign in
        </button>
      </header>

      <main id="landing-main" className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-copy">
            <span className="landing-eyebrow">
              <span className="landing-eyebrow-dot" aria-hidden="true" />
              <span>Minimalist listening workspace</span>
            </span>
            <h1 className="landing-title" id="landing-title">A quieter way to enjoy music.</h1>
            <p className="landing-subtitle">
              Discover music across languages, follow live synced lyrics, and keep your playlists in sync across devices.
            </p>
            <div className="landing-cta-row">
              <button type="button" className="landing-cta-primary" onClick={() => openAuth('signup')}>
                <span>Get started</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="landing-preview-strip" aria-hidden="true">
            <div className="landing-preview-track">
              <span className="landing-preview-art"><Music2 size={18} /></span>
              <div className="landing-preview-meta">
                <strong>Quiet Studio Playback</strong>
                <span>320kbps Audio · Synced LRC · Multi-Device Handoff</span>
              </div>
            </div>
            <div className="landing-preview-tags">
              <span className="landing-preview-tag">Synced Lyrics</span>
              <span className="landing-preview-tag">Tagged M4A</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-brand">
          <span className="brand-dot"><Music2 size={14} aria-hidden="true" /></span>
          <span>© 2026 music</span>
        </div>
        <div className="landing-theme-switch" role="group" aria-label="Theme">
          {[
            { value: 'light', label: 'Light theme', Icon: Sun },
            { value: 'dark', label: 'Dark theme', Icon: Moon },
            { value: 'system', label: 'Use system theme', Icon: Laptop }
          ].map(({ value, label, Icon }) => (
            <button
              type="button"
              key={value}
              className={themePreference === value ? 'is-active' : ''}
              aria-pressed={themePreference === value}
              aria-label={label}
              title={label}
              onClick={() => onSelectTheme?.(value)}
            >
              <Icon size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
      </footer>
    </div>
  )
}
