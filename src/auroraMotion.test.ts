import { expect, it } from 'vitest'
import { forecastTransition, previewClock, sceneMotion } from './auroraMotion'

const utc = Date.UTC(2026,11,9,1)

it('recreates the same UTC pose after seeking away and back', () => {
  const offset = previewClock()
  expect(offset(utc, 0, false)).toBe(0)
  expect(offset(utc, 1350, false)).toBe(1)
  expect(offset(utc+1800000, 1400, false)).toBe(0)
  expect(offset(utc, 1500, false)).toBe(0)
  expect(sceneMotion(utc,0,.7)).not.toEqual(sceneMotion(utc+1800000,0,.7))
})

it('freezes timelapse and panorama poses regardless of frame time', () => {
  const offset = previewClock()
  offset(utc,0,false)
  expect(offset(utc,4000,true)).toBe(0)
  expect(offset(utc,9000,true)).toBe(0)
  expect(offset(utc,9100,false)).toBe(0)
})

it('keeps the magnetic midnight seam continuous', () => {
  const a = sceneMotion(utc,0,.7)
  const b = sceneMotion(utc,24,.7)
  expect(a.drift).toBeCloseTo(b.drift,10)
  expect(a.pulse).toBeCloseTo(b.pulse,10)
})

it('blends consecutive forecasts only', () => {
  expect(forecastTransition(utc,utc+300000,0)).toBe(0)
  expect(forecastTransition(utc,utc+300000,1000)).toBe(.5)
  expect(forecastTransition(utc,utc+300000,2000)).toBe(1)
  expect(forecastTransition(utc,utc+3600000,100)).toBe(1)
  expect(forecastTransition(utc,utc-300000,100)).toBe(1)
})
