const DEFAULT_ACCENT_DARK = '#2dd4bf'
const DEFAULT_ACCENT_LIGHT = '#087f70'
const MAX_ACCENT_CACHE = 80
const accentCache = new Map()

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n))
}

function rgbToHsl(r, g, b) {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h / 6, s, l]
}

function hslToRgb(h, s, l) {
  if (s === 0) {
    const val = Math.round(l * 255)
    return [val, val, val]
  }
  const hue2rgb = (p, q, t) => {
    let tn = t
    if (tn < 0) tn += 1
    if (tn > 1) tn -= 1
    if (tn < 1 / 6) return p + (q - p) * 6 * tn
    if (tn < 1 / 2) return q
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
  ]
}

function relativeLuminance(r, g, b) {
  const toLinear = (c) => {
    const n = c / 255
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

function toHex(r, g, b) {
  return `#${[r, g, b].map((v) => clamp(v, 0, 255).toString(16).padStart(2, '0')).join('')}`
}

export function getFallbackAccent(theme = 'dark') {
  if (theme === 'light') {
    return {
      accent: DEFAULT_ACCENT_LIGHT,
      ink: '#ffffff',
      soft: 'rgba(8, 127, 112, 0.12)',
      rgb: '8, 127, 112'
    }
  }
  return {
    accent: DEFAULT_ACCENT_DARK,
    ink: '#090b0b',
    soft: 'rgba(45, 212, 191, 0.14)',
    rgb: '45, 212, 191'
  }
}

function setCachedAccent(key, value) {
  if (accentCache.has(key)) accentCache.delete(key)
  accentCache.set(key, value)
  if (accentCache.size > MAX_ACCENT_CACHE) {
    accentCache.delete(accentCache.keys().next().value)
  }
}

export function extractClampedAccent(src, theme = 'dark') {
  const fallback = getFallbackAccent(theme)
  if (!src || typeof document === 'undefined') return Promise.resolve(fallback)

  const cacheKey = `${theme}:${src}`
  if (accentCache.has(cacheKey)) {
    const cached = accentCache.get(cacheKey)
    setCachedAccent(cacheKey, cached)
    return Promise.resolve(cached)
  }

  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 16
        canvas.height = 16
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return resolve(fallback)

        ctx.drawImage(img, 0, 0, 16, 16)
        const { data } = ctx.getImageData(0, 0, 16, 16)

        let rSum = 0
        let gSum = 0
        let bSum = 0
        let weightSum = 0

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue
          const r = data[i]
          const g = data[i + 1]
          const b = data[i + 2]
          const max = Math.max(r, g, b)
          const min = Math.min(r, g, b)
          const sat = max === 0 ? 0 : (max - min) / max
          const lum = (r + g + b) / (3 * 255)
          if (lum < 0.08 || lum > 0.92) continue
          const w = 1 + sat * 3
          rSum += r * w
          gSum += g * w
          bSum += b * w
          weightSum += w
        }

        if (weightSum === 0) {
          setCachedAccent(cacheKey, fallback)
          return resolve(fallback)
        }

        const avgR = rSum / weightSum
        const avgG = gSum / weightSum
        const avgB = bSum / weightSum
        const [h, s, l] = rgbToHsl(avgR, avgG, avgB)

        if (s < 0.1) {
          setCachedAccent(cacheKey, fallback)
          return resolve(fallback)
        }

        const clampedS = clamp(s, 0.44, 0.72)
        const clampedL = theme === 'light' ? clamp(l, 0.30, 0.42) : clamp(l, 0.56, 0.68)
        const [cr, cg, cb] = hslToRgb(h, clampedS, clampedL)

        const lum = relativeLuminance(cr, cg, cb)
        const result = {
          accent: toHex(cr, cg, cb),
          ink: lum > 0.38 ? '#0a0c0c' : '#ffffff',
          soft: `rgba(${cr}, ${cg}, ${cb}, ${theme === 'light' ? 0.12 : 0.15})`,
          rgb: `${cr}, ${cg}, ${cb}`
        }

        setCachedAccent(cacheKey, result)
        resolve(result)
      } catch {
        setCachedAccent(cacheKey, fallback)
        resolve(fallback)
      }
    }
    img.onerror = () => {
      setCachedAccent(cacheKey, fallback)
      resolve(fallback)
    }
    img.src = src
  })
}
