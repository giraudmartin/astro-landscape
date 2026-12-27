import { expect, it } from 'vitest'
import { j2000ToHorizontal } from '../celestialObjects/position'
import { HYG_BRIGHT_STARS } from '../hygBrightStars'
import { polarPositions } from '../polarPositions'

it.each([45, -45])('projects catalogue stars in an inverted scope at latitude %d', lat => {
  const rad = Math.PI / 180
  const hips = lat > 0 ? [11767] : [104382, 92824, 112355, 115836]
  for (const lon of [-75, 120]) {
    for (const hour of [0, 6, 12, 18]) {
      const utc = Date.UTC(2026, 6, 14, hour)
      const points = polarPositions(lat < 0, lon, utc)
      expect(points).toHaveLength(hips.length)
      points.forEach(({x, y}, i) => {
        const star = hips[i] === 112355 ? {raHours:22.758224,decDeg:-88.818294} : HYG_BRIGHT_STARS.find(s => s.hip === hips[i])!
        const sky = j2000ToHorizontal(star.raHours, star.decDeg, lat, lon, 0, utc)
        const az = (sky.azimuthDeg - (lat < 0 ? 180 : 0)) * rad
        const alt = sky.altitudeDeg * rad
        const pole = Math.abs(lat) * rad
        const right = Math.cos(alt) * Math.sin(az)
        const up = Math.sin(alt) * Math.cos(pole) - Math.cos(alt) * Math.sin(pole) * Math.cos(az)
        // Horizontal coordinates include atmospheric refraction, unlike the dial.
        const cosine = (-x * right + y * up) / (Math.hypot(x,y) * Math.hypot(right,up))
        expect(cosine).toBeGreaterThan(Math.cos(2 * rad))
      })
    }
  }
})
