import { expect, it } from 'vitest'
import { nearbyObjects, parseSkyPoint, pickedSkyPoint } from '../celestialObjects/skyPick'
import { objectHorizontalAt, SOLAR_SYSTEM_OBJECTS } from '../celestialObjects'
import { buildShareSearch, parseShareLink } from '../shareLink'

const pick = {
  lat: 45, lon: 6, elevationM: 1200, utcMs: Date.UTC(2026, 11, 15, 11),
  az: 359.99, alt: 40, toleranceDeg: 0.1,
}

it('restores a clicked sky position from a share link and follows the sky', () => {
  const point = pickedSkyPoint(pick)
  const url = buildShareSearch({ lat: pick.lat, lon: pick.lon, targetId: point.id })
  const restored = parseSkyPoint(parseShareLink(url)!.targetId!)!
  const position = (time: number) => objectHorizontalAt(restored, pick.lat, pick.lon, pick.elevationM, time)!
  expect(position(pick.utcMs).azimuthDeg).toBeCloseTo(pick.az, 4)
  expect(position(pick.utcMs).altitudeDeg).toBeCloseTo(pick.alt, 4)
  expect(position(pick.utcMs + 3600000).azimuthDeg).not.toBeCloseTo(pick.az, 1)
  expect(parseSkyPoint('sky:25.0000000:95.000000')).toBeNull()
})

it('orders nearby targets across north and excludes distant objects', () => {
  const points = [0.01, 1, 359.99].map(az => pickedSkyPoint({ ...pick, az }))
  expect(nearbyObjects(pick, points).map(m => m.object)).toEqual([points[2], points[0]])
})

it('recognizes the solar disk using the observer and time of the click', () => {
  const sun = SOLAR_SYSTEM_OBJECTS.find(o => o.type === 'sun')!
  const pos = objectHorizontalAt(sun, pick.lat, pick.lon, pick.elevationM, pick.utcMs)!
  const sky = { ...pick, az: pos.azimuthDeg, alt: pos.altitudeDeg + 0.2 }
  expect(nearbyObjects(sky, SOLAR_SYSTEM_OBJECTS)[0].object).toBe(sun)
})
