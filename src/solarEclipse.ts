import type { SkySample } from './skySamples'

// Area outside the lunar disc, in units of the solar disc's area.
export function visibleSolarFraction(d: number, k: number): number {
  if (d >= 1 + k) return 1
  if (d <= Math.abs(1 - k)) return Math.max(0, 1 - k * k)
  const x = (d * d + 1 - k * k) / (2 * d)
  const acos = (v: number) => Math.acos(Math.max(-1, Math.min(1, v)))
  const overlap = acos(x) + k * k * acos((d - x) / k) - d * Math.sqrt(Math.max(0, 1 - x * x))
  return Math.max(0, Math.min(1, 1 - overlap / Math.PI))
}

export function solarEclipse(s: SkySample) {
  const daylight = { light: 1, proximity: 0 }
  if (s.sunAltitudeDeg < -0.75) return daylight
  // Use topocentric separation before refraction, like the contact calculation.
  const d = s.separationDeg / s.sunRadiusDeg
  if (!Number.isFinite(d) || d >= 6) return daylight
  const k = s.angularDiameterDeg / (2 * s.sunRadiusDeg)
  // Fade out normal lunar glow before first contact, reverse after last contact.
  const t = Math.min(1, (6 - d) / 3)
  return { light: visibleSolarFraction(d, k), proximity: t * t * (3 - 2 * t) }
}
