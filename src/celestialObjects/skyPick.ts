import { horizontalToJ2000, objectHorizontalAt } from './position'
import type { CelestialObject } from './types'

export type SkyPick = {
  lat: number
  lon: number
  elevationM: number
  utcMs: number
  alt: number
  az: number
  toleranceDeg: number
}

function skyPoint(raHours: number, decDeg: number): CelestialObject {
  const ra = raHours.toFixed(7)
  const dec = decDeg.toFixed(6)
  return {
    id: 'sky:' + ra + ':' + dec, type: 'sky_point',
    name: 'J2000 · ' + ra + ' h ' + dec + '°',
    raHours, decDeg, mag: null, constellation: null, aliases: [], catalogIds: {},
  }
}

export function parseSkyPoint(id: string) {
  const match = /^sky:(\d{1,2}\.\d{7}):(-?\d{1,2}\.\d{6})$/.exec(id)
  if (!match) return null
  const ra = Number(match[1])
  const dec = Number(match[2])
  return ra <= 24 && Math.abs(dec) <= 90 ? skyPoint(ra, dec) : null
}

export function pickedSkyPoint({ alt, az, lat, lon, elevationM, utcMs }: SkyPick) {
  const eq = horizontalToJ2000(alt, az, lat, lon, elevationM, utcMs)
  return skyPoint(eq.raHours, eq.decDeg)
}

const rad = Math.PI / 180
function separation(a: number, b: number, deltaLon: number) {
  return Math.acos(Math.min(1, Math.max(-1,
    Math.sin(a * rad) * Math.sin(b * rad) +
    Math.cos(a * rad) * Math.cos(b * rad) * Math.cos(deltaLon * rad),
  ))) / rad
}

export function nearbyObjects(pick: SkyPick, objects: readonly CelestialObject[]) {
  const { lat, lon, elevationM, utcMs, alt, az, toleranceDeg } = pick
  const eq = horizontalToJ2000(alt, az, lat, lon, elevationM, utcMs)
  const matches: { object: CelestialObject; distance: number }[] = []
  for (const object of objects) {
    // Pre-filter fixed objects before computing apparent positions with refraction.
    if (object.decDeg != null && object.raHours != null &&
      separation(eq.decDeg, object.decDeg, (eq.raHours - object.raHours) * 15) > toleranceDeg + 1) continue
    const pos = objectHorizontalAt(object, lat, lon, elevationM, utcMs)
    if (!pos) continue
    const distance = separation(alt, pos.altitudeDeg, az - pos.azimuthDeg)
    const disk = object.type === 'sun' || object.type === 'moon'
    if (distance <= Math.max(toleranceDeg, disk ? 0.28 : 0)) matches.push({ object, distance })
  }
  return matches.sort((a, b) => a.distance - b.distance).slice(0, 3)
}
