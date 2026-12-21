import { Body, Illumination } from 'astronomy-engine'
import { sampleAtmospherePalette } from './atmosphereSky'

const blueHour = sampleAtmospherePalette(-5).zenith
const solarStops: [number, string][] = [
  [-2, sampleAtmospherePalette(-1).belt],
  [-1, sampleAtmospherePalette(-1).horizonSun],
  [4, sampleAtmospherePalette(4).horizonSun],
  [12, sampleAtmospherePalette(25).zenith],
]

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function parseHexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  if (h.length !== 6) return [0, 0, 0]
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ]
}

function mixHexCss(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseHexRgb(a)
  const [br, bg, bb] = parseHexRgb(b)
  const u = clamp01(t)
  const r = Math.round(ar + (br - ar) * u)
  const g = Math.round(ag + (bg - ag) * u)
  const bl = Math.round(ab + (bb - ab) * u)
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`
}

export function moonFractionAt(ms: number): number {
  return Illumination(Body.Moon, new Date(ms)).phase_fraction
}

// Same light response and blue shift as the sky dome, sampled towards
// the zenith so the narrow warm horizon doesn't dominate the timeline.
export function eclipseTimelineColor(base: string, light: number): string {
  if (light >= 1) return base
  const [r, g, b] = parseHexRgb(base)
  const tint = mixHexCss('#5796f0', '#ffffff', light)
  const [tr, tg, tb] = parseHexRgb(tint)
  const shaded = [r * tr, g * tg, b * tb]
    .map(channel => Math.round(channel / 255).toString(16).padStart(2, '0')).join('')
  return mixHexCss('#0b152e', shaded, light ** 0.39)
}

// Visual scale for the timeline, not a photometric sky brightness estimate.
export function moonlightStrength(moonAlt: number, fraction: number): number {
  const height = Math.sin(Math.max(0, moonAlt) * Math.PI / 180)
  return Math.sqrt(height) * fraction
}

export function timelineColor(sunAlt: number, moonAlt: number, fraction: number): string {
  // Fade twilight towards the moonlit sky so a high Moon never fades out
  // and reappears as the Sun crosses the astronomical twilight boundary.
  const strength = moonlightStrength(moonAlt, fraction)
  let low = -5
  let color = mixHexCss(blueHour, '#7289bb', strength)
  if (sunAlt <= low) {
    const night = mixHexCss('#12192c', '#5876a6', strength)
    return mixHexCss(night, color, (sunAlt + 18) / 13)
  }
  for (const [high, next] of solarStops) {
    if (sunAlt <= high) {
      return mixHexCss(color, next, (sunAlt - low) / (high - low))
    }
    low = high
    color = next
  }
  return color
}
