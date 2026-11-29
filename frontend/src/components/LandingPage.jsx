import React from 'react'
import { Heart, Moon, Music2, Search, Sun } from 'lucide-react'

const FEATURES = [
  { icon: Search, title: 'Find music' },
  { icon: Music2, title: 'Listen your way' },
  { icon: Heart, title: 'Keep your favorites' }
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
          <button type="button" className="landing-btn-ghost" onClick={() => onOpenAuth('signin')}>
            Sign in
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-copy">
            <p className="landing-eyebrow">YOUR MUSIC SPACE</p>
            <h1 className="landing-title" id="landing-title">A quieter way to enjoy music.</h1>
            <p className="landing-subtitle">
              Find the songs you love, follow along with lyrics, and keep your favorites close.
            </p>
            <div className="landing-cta-row">
              <button type="button" className="landing-cta-primary" onClick={() => onOpenAuth('signup')}>
                Get started
              </button>
              <button type="button" className="landing-cta-secondary" onClick={() => onOpenAuth('signin')}>
                I already have an account
              </button>
            </div>

            <ul className="landing-features" aria-label="Features">
              {FEATURES.map(({ icon: Icon, title }) => (
                <li key={title} className="landing-feature-card">
                  <Icon size={16} aria-hidden="true" />
                  <span>{title}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
    </div>
  )
}
