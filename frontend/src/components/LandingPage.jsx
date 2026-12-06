import React from 'react'
import { ArrowRight, Laptop, Moon, Music2, Sun } from 'lucide-react'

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
            <h1 className="landing-title" id="landing-title">A quieter way to enjoy music.</h1>
            <p className="landing-subtitle">
              Discover music, follow synced lyrics, and keep the songs you love close.
            </p>
            <div className="landing-cta-row">
              <button type="button" className="landing-cta-primary" onClick={() => openAuth('signup')}>
                <span>Get started</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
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
          ].map(({ value, label, Icon }) => {
            return (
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
            )
          })}
        </div>
      </footer>
    </div>
  )
}
