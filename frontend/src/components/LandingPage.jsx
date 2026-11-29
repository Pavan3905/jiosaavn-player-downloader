import React from 'react'
import { Disc3, FileText, Heart, Moon, Music2, Sun } from 'lucide-react'

const FEATURES = [
  { icon: Disc3, title: 'Playback' },
  { icon: FileText, title: 'Lyrics' },
  { icon: Heart, title: 'Your library' }
]

export function LandingPage({ theme, onToggleTheme, onOpenAuth }) {
  return (
    <div className="landing-shell">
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
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-copy">
            <h1 className="landing-title" id="landing-title">Discover music</h1>
            <p className="landing-subtitle">
              Search and play tracks, follow lyrics, and save your library.
            </p>
            <div className="landing-cta-row">
              <button
                type="button"
                className="landing-cta-primary"
                onClick={() => onOpenAuth('signup')}
              >
                Create account
              </button>
            </div>

            <section className="landing-features" aria-label="Features">
              {FEATURES.map(({ icon: Icon, title }) => (
                <div key={title} className="landing-feature-card">
                  <Icon size={16} aria-hidden="true" />
                  <h2>{title}</h2>
                </div>
              ))}
            </section>
          </div>

          <div className="landing-preview" aria-hidden="true">
            <div className="record-disc">
              <span className="record-label"><Music2 size={19} /></span>
            </div>
            <div className="record-sleeve">
              <span className="record-sleeve-mark" />
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
