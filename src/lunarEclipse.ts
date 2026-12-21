import { Body, GeoMoon, GeoVector, KM_PER_AU, Observer, RotateVector, Rotation_EQJ_HOR, Vector } from 'astronomy-engine'
import { visibleSolarFraction } from './solarEclipse'

// Match Astronomy Engine's EarthShadow: mean Earth plus 88 km of atmosphere.
const EARTH = 6459
const SUN = 695700
const MOON = 1737.4

/** Shadow plane through the Moon, in lunar radii, with J2000 axes. */
export function earthShadow(utcMs: number) {
  const date = new Date(utcMs)
  const s = GeoVector(Body.Sun, date, true)
  const m = GeoMoon(date)
  const u = -(m.x*s.x + m.y*s.y + m.z*s.z) / (s.x*s.x + s.y*s.y + s.z*s.z)
  const scale = KM_PER_AU / MOON
  const offset = new Vector(
    (-u*s.x - m.x)*scale, (-u*s.y - m.y)*scale, (-u*s.z - m.z)*scale, s.t,
  )
  const distance = u > 0 ? offset.Length() : Infinity
  const umbra = (EARTH - u * (SUN - EARTH)) / MOON
  const penumbra = (EARTH + u * (SUN + EARTH)) / MOON
  const covered = 1 - visibleSolarFraction(distance, umbra)
  // Integrate the direct light across concentric rings of the penumbra.
  let light = 1
  if (distance < penumbra + 1) {
    let sum = 0
    for (let i = 0; i < 12; i++) {
      const t = (i + 0.5) / 12
      sum += visibleSolarFraction(distance, umbra + t * (penumbra - umbra))
    }
    light = 0.002 + 0.998 * sum / 12
  }
  return { distance, offset, umbra, penumbra, covered, light }
}

export function lunarShadowAt(utcMs: number, fraction: number) {
  if (fraction < 0.997) return null
  const shadow = earthShadow(utcMs)
  return shadow.distance < shadow.penumbra + 1 ? shadow : null
}

export function localShadowOffset(shadow: ReturnType<typeof earthShadow>, lat: number, lon: number, elevationM: number) {
  const rotation = Rotation_EQJ_HOR(shadow.offset.t, new Observer(lat, lon, elevationM))
  const v = RotateVector(rotation, shadow.offset)
  // Astronomy Engine north, west, up -> Three.js east, up, south.
  return { x: -v.y, y: v.z, z: -v.x }
}
