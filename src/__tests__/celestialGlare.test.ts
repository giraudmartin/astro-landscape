import { expect, it } from 'vitest'
import { PerspectiveCamera } from 'three'
import {
  coronaVisibility, diamondGain, lunarGlare, moonVisibility, projectedFocalMm, solarGlare,
} from '../celestialGlare'
import { FOCAL_LENGTH_MAX_MM, FOCAL_LENGTH_MIN_MM } from '../lensFov'
import { solarEclipse, visibleSolarFraction } from '../solarEclipse'
import { sampleMoonSkyAt } from '../skySamples'

it('matches landscape and portrait exposure throughout the full-frame focal range', () => {
  const camera = new PerspectiveCamera()
  let worstError = 0
  for (const aspect of [1.5, 1 / 1.5]) {
    camera.aspect = aspect
    for (let f = FOCAL_LENGTH_MIN_MM; f <= FOCAL_LENGTH_MAX_MM; f++) {
      camera.fov = 360 / Math.PI * Math.atan(18 / Math.max(1, aspect) / f)
      camera.updateProjectionMatrix()
      worstError = Math.max(worstError, Math.abs(projectedFocalMm(camera) - f))
    }
  }
  expect(worstError).toBeLessThan(1e-8)
})

it('keeps the annulus free of a false diamond on either side of alignment', () => {
  for (const k of [.9, .97, .999]) {
    for (let i = 0; i <= 200; i++) {
      const d = i / 100
      const light = visibleSolarFraction(d, k)
      expect(diamondGain(light, d, k)).toBe(0)
    }
  }
})

it('keeps a visible diamond at both contacts in Dallas and suppresses it in totality', () => {
  const samples = ['18:40:29', '18:42:37', '18:44:45'].map(time => {
    const sample = sampleMoonSkyAt({
      latitude: 32.78, longitude: -96.8, elevationMeters: 0,
      utcMs: Date.parse('2024-04-08T' + time + 'Z'),
    })
    const { light } = solarEclipse(sample)
    return diamondGain(light, sample.separationDeg / sample.sunRadiusDeg,
      sample.angularDiameterDeg / (2 * sample.sunRadiusDeg))
  })
  expect(samples[0]).toBeGreaterThan(.8)
  expect(samples[1]).toBe(0)
  expect(samples[2]).toBeGreaterThan(.8)
})

it('keeps low-altitude extinction separate from the total eclipse silhouette', () => {
  expect(moonVisibility(9, 1, -8, .45)).toBe(0)
  expect(moonVisibility(9, 1, -8, 10)).toBeGreaterThan(0)
  expect(moonVisibility(0, 0, 1, 1)).toBe(1)
  expect(moonVisibility(.01, .01, 6, 6)).toBe(0)
  expect(moonVisibility(45, 1, 1, 1)).toBe(1)
})

it('only exposes a diamond at a short arc near contact', () => {
  expect(diamondGain(.00063, .061, 1.055)).toBeGreaterThan(.9)
  expect(diamondGain(.01, .09, 1.055)).toBe(0)
  expect(diamondGain(.00063, .061, .97)).toBe(0)
  expect(diamondGain(0, .03, 1.055)).toBe(0)
  expect(coronaVisibility(.01)).toBe(0)
  expect(coronaVisibility(0)).toBe(1)
  expect(solarGlare(14, 60, 0)).toBe(0)
})

it('keeps exposure monotonic through a continuous zoom for every phase', () => {
  for (const phase of [0, .007, .035, .11, .5, .81, 1]) {
    for (const sun of [-30, -6, 0, 45]) {
      let prev = lunarGlare(FOCAL_LENGTH_MIN_MM, sun, 6, phase)
      for (let f = FOCAL_LENGTH_MIN_MM + 1; f <= FOCAL_LENGTH_MAX_MM; f++) {
        const next = lunarGlare(f, sun, 6, phase)
        if (!(next.bloom <= prev.bloom && next.strength <= prev.strength &&
          next.bloom >= 0 && next.strength >= 0)) throw new Error('Unexpected glare at ' + f + ' mm')
        prev = next
      }
      expect(prev.bloom + prev.strength).toBe(0)
    }
  }
})

it('retains a bright unresolved crescent with less spill than a full Moon', () => {
  const crescent = lunarGlare(35, -13, 24, .11)
  expect(crescent.strength).toBeGreaterThan(.9)
  expect(crescent.bloom).toBeGreaterThan(.3)
  expect(crescent.bloom).toBeLessThan(lunarGlare(35, -13, 24, 1).bloom)
  expect(lunarGlare(35, -13, 2, .11).bloom).toBeLessThan(crescent.bloom)
})

it('fades glare with focal length and keeps the night bloom out of daylight and conjunction', () => {
  const levels = [35, 85, 135, 200, 1200].map(f => lunarGlare(f, -15, 35, .15).bloom)
  expect(levels[4]).toBe(0)
  for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeLessThan(levels[i - 1])
  expect(lunarGlare(35, 0, 30, .11).bloom).toBe(0)
  expect(lunarGlare(35, -15, 30, 0).bloom).toBe(0)
})
