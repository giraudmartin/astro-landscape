/**
 * Sky samples for Sun/Moon discs + trajectories.
 * Ported from Photo Sightline `moonTrajectoryPreview.ts` (sampling only).
 */
import {
  AngleBetween,
  Atmosphere,
  Body,
  Equator,
  Horizon,
  Illumination,
  KM_PER_AU,
  MoonPhase,
  Observer,
  Refraction,
} from 'astronomy-engine'
import { isWaxingMoon } from './moonGlobe'
import { Vector3 } from 'three'

const MOON_MEAN_RADIUS_KM = 1737.4
const RAD2DEG = 180 / Math.PI
/** Dense enough for a smooth full rise→set arc. */
const SAMPLE_STEP_MS = 3 * 60 * 1000

export type SkySample = {
  umbra?: { axis: Vector3; offsetKm: Vector3; radiusKm: number }
  datetimeUtc: string
  azimuthDeg: number
  altitudeApparentDeg: number
  sunRadiusDeg: number
  /** Apparent vertical diameter relative to the unrefracted diameter. */
  sunVerticalScale?: number
  separationDeg: number
  angularDiameterDeg: number
  /** Apparent solar altitude (deg) at the same instant — drives sky lighting. */
  sunAltitudeDeg: number
  /** Solar azimuth (deg) — places sunset glow / Belt of Venus opposite. */
  sunAzimuthDeg: number
  /** Astronomy Engine Illumination.phase_fraction (0 = new, 1 = full). */
  illuminationFraction: number
  /** N-hemisphere: waxing lit on the right (from MoonPhase elongation). */
  waxing: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function apparentAltitudeDeg(
  geometricAltitudeDeg: number,
  observerElevationMeters: number,
): number {
  const seaLevelLift = Refraction('normal', geometricAltitudeDeg)
  const elevation = clamp(observerElevationMeters, -500, 100_000)
  return geometricAltitudeDeg + seaLevelLift * Atmosphere(elevation).density
}

function angularDiameterDegFromDistanceKm(distanceKm: number): number {
  const denom = Math.sqrt(distanceKm * distanceKm - MOON_MEAN_RADIUS_KM ** 2)
  if (
    !Number.isFinite(distanceKm) ||
    distanceKm <= MOON_MEAN_RADIUS_KM ||
    !Number.isFinite(denom)
  ) {
    return Number.NaN
  }
  return 2 * RAD2DEG * Math.atan(MOON_MEAN_RADIUS_KM / denom)
}

// Geometric topocentric positions in the sky dome's east/up/south frame.
// Refraction bends the apparent discs but must not move the shadow cone.
function positionKm(h: { altitude: number; azimuth: number }, km: number) {
  const alt = h.altitude / RAD2DEG
  const az = h.azimuth / RAD2DEG
  return new Vector3(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)).multiplyScalar(km)
}

function sampleAt(
  observer: Observer,
  elevationMeters: number,
  utcMs: number,
): SkySample {
  const datetimeUtc = new Date(utcMs)
  const equator = Equator(Body.Moon, datetimeUtc, observer, true, true)
  const geometric = Horizon(datetimeUtc, observer, equator.ra, equator.dec)
  const distanceKm = equator.dist * KM_PER_AU
  const sunEq = Equator(Body.Sun, datetimeUtc, observer, true, true)
  const sunHoriz = Horizon(datetimeUtc, observer, sunEq.ra, sunEq.dec)
  const illum = Illumination(Body.Moon, datetimeUtc)
  const separationDeg = AngleBetween(equator.vec, sunEq.vec)
  let umbra: SkySample['umbra']
  if (separationDeg < 1 && sunHoriz.altitude > -2) {
    const moon = positionKm(geometric, distanceKm)
    const axis = positionKm(sunHoriz, sunEq.dist * KM_PER_AU).sub(moon)
    const slope = (695700 - MOON_MEAN_RADIUS_KM) / axis.length()
    axis.normalize()
    // Closest point of the Sun–Moon axis to the observer, in km.
    const depth = moon.dot(axis)
    const radiusKm = MOON_MEAN_RADIUS_KM - depth * slope
    if (radiusKm > 0) umbra = { axis, offsetKm: moon.addScaledVector(axis, -depth), radiusKm }
  }
  const sunRadiusDeg = RAD2DEG * Math.asin(695700 / (sunEq.dist * KM_PER_AU))
  const sunVerticalScale = sunHoriz.altitude < 12 && sunHoriz.altitude > -2
    ? clamp((apparentAltitudeDeg(sunHoriz.altitude + sunRadiusDeg, elevationMeters) -
        apparentAltitudeDeg(sunHoriz.altitude - sunRadiusDeg, elevationMeters)) / (2 * sunRadiusDeg), .78, 1)
    : 1
  return {
    datetimeUtc: datetimeUtc.toISOString(),
    azimuthDeg: geometric.azimuth,
    altitudeApparentDeg: apparentAltitudeDeg(
      geometric.altitude,
      elevationMeters,
    ),
    angularDiameterDeg: angularDiameterDegFromDistanceKm(distanceKm),
    sunRadiusDeg,
    sunVerticalScale,
    separationDeg,
    umbra,
    sunAltitudeDeg: apparentAltitudeDeg(sunHoriz.altitude, elevationMeters),
    sunAzimuthDeg: sunHoriz.azimuth,
    illuminationFraction: Math.min(1, Math.max(0, illum.phase_fraction)),
    waxing: isWaxingMoon(MoonPhase(datetimeUtc)),
  }
}

/** Single-instant sample (disc placement at the playhead). */
export function sampleMoonSkyAt(input: {
  latitude: number
  longitude: number
  elevationMeters: number
  utcMs: number
}): SkySample {
  const observer = new Observer(
    input.latitude,
    input.longitude,
    input.elevationMeters,
  )
  return sampleAt(observer, input.elevationMeters, input.utcMs)
}

/** Dense path samples for Sun/Moon trajectory guides (Photo Sightline). */
export function sampleMoonSkyPath(input: {
  latitude: number
  longitude: number
  elevationMeters: number
  startUtc: Date
  endUtc: Date
  stepMs?: number
}): SkySample[] {
  const step = input.stepMs ?? SAMPLE_STEP_MS
  const start = input.startUtc.getTime()
  const end = input.endUtc.getTime()
  if (!(end > start) || !Number.isFinite(start) || !Number.isFinite(end)) {
    return []
  }

  const observer = new Observer(
    input.latitude,
    input.longitude,
    input.elevationMeters,
  )
  const samples: SkySample[] = []
  for (let t = start; t <= end; t += step) {
    samples.push(sampleAt(observer, input.elevationMeters, t))
  }
  return samples
}
