import type { SkySample } from '../skySamples'

const rad = Math.PI / 180
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const fraction = (angle: number) => (1 - Math.cos(angle * rad)) / 2
export const elongation = (percent: number) => Math.acos(1 - percent / 50) / rad
export const distance = (diameter: number) => 1737.4 / Math.sin(diameter * rad / 2)

export type Geometry = { moon: number; sun: number; angle: number; km: number; right: boolean }

// Keep the most recently adjusted quantity fixed on the celestial sphere.
export function adjust(g: Geometry, patch: Partial<Geometry>): Geometry {
  const next = { ...g, ...patch }
  const { moon, sun, angle } = next
  if (patch.angle !== undefined) {
    next.sun = clamp(sun, Math.abs(90 + moon - angle) - 90, 90 - Math.abs(90 - moon - angle))
  } else {
    next.angle = clamp(angle, Math.abs(moon - sun), 180 - Math.abs(moon + sun))
  }
  return next
}

export function freeSample(g: Geometry, utcMs: number): SkySample {
  const m = g.moon * rad, s = g.sun * rad
  const cosAz = (Math.cos(g.angle * rad) - Math.sin(m) * Math.sin(s)) /
    Math.max(1e-12, Math.cos(m) * Math.cos(s))
  return {
    datetimeUtc: new Date(utcMs).toISOString(),
    azimuthDeg: 180, altitudeApparentDeg: g.moon,
    sunAltitudeDeg: g.sun, sunAzimuthDeg: 180 + (g.right ? 1 : -1) * Math.acos(clamp(cosAz, -1, 1)) / rad,
    angularDiameterDeg: 2 * Math.asin(1737.4 / g.km) / rad,
    sunRadiusDeg: .2666, separationDeg: g.angle,
    illuminationFraction: fraction(g.angle), waxing: g.right,
  }
}
