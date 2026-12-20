import { expect, it } from 'vitest'
import { atmosphereRadiance, sunDirectionFromAltAz } from '../atmosphereSky'

it.each([-3, -4, -6])('keeps a single pink arch above the shadow at sun altitude %i°', alt => {
  const sun = sunDirectionFromAltAz(alt, 0)
  const profile = Array.from({ length: 81 }, (_, i) => {
    const [r, , b] = atmosphereRadiance(sunDirectionFromAltAz(i / 4, 180), sun)
    return r - b
  })
  expect(profile[0]).toBeLessThan(0)
  const peaks = profile.filter((value, i) =>
    i > 0 && i < profile.length - 1 && value > profile[i - 1] && value >= profile[i + 1],
  )
  expect(peaks).toHaveLength(1)
  expect(profile.indexOf(peaks[0]) / 4).toBeGreaterThan(-alt)
})
