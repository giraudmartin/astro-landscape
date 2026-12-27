import { EquatorFromVector, RotateVector, Rotation_EQJ_EQD, SiderealTime, Spherical, VectorFromSphere } from 'astronomy-engine'
import { HYG_BRIGHT_STARS } from './hygBrightStars'

const bright = (hip:number) => HYG_BRIGHT_STARS.find(star => star.hip === hip)!
// Keep σ first for the clock. The unlabelled point in Star Adventurer Fig. 25
// matches HIP 112355 in HYG v4.1 (mag 6.55, beyond the bright-star extract).
const octans = [bright(104382), bright(92824), {hip:112355, raHours:22.758224, decDeg:-88.818294}, bright(115836)]
export const polarStars = (south: boolean) => south ? octans : [bright(11767)]

export function polarPositions(south: boolean, lon: number, utc: number) {
  const date = new Date(utc)
  const rotation = Rotation_EQJ_EQD(date)
  const meridian = 15 * SiderealTime(date) + lon
  return polarStars(south).map(star => {
    const j2000 = VectorFromSphere(new Spherical(star.decDeg, 15 * star.raHours, 1), date)
    const eq = EquatorFromVector(RotateVector(rotation, j2000))
    // Inverted optics. At upper culmination the star sits below the pole.
    const angle = (180 + (south ? 1 : -1) * (meridian - 15 * eq.ra) + 720) % 360
    const distanceDeg = 90 - Math.abs(eq.dec)
    const radius = south ? distanceDeg * 47 : 168
    const radians = angle * Math.PI / 180
    return { angle, distanceDeg, x: radius * Math.sin(radians), y: -radius * Math.cos(radians) }
  })
}
